/** Server/Worker only. RFC 9421 signatures via Cloudflare's http-message-sig. */
import { appendSignature, createSignature, verifySignature, webcrypto } from "http-message-sig";
export type Purpose="browser"|"jobs";
export interface SignOptions { purpose:Purpose; keyId:string; privateKey:JsonWebKey; clientIp:string; requestId?:string; now?:number; }
export interface VerifyOptions { purpose:Purpose; publicKeys:Record<string,JsonWebKey>; claimNonce:(scopedKey:string,ttlSeconds:number)=>Promise<boolean>; now?:number; }
export interface TransportOptions { expectedOrigin?:string; deploymentOrigin?:string; allowLoopback?:boolean; }
export class GatewayError extends Error { constructor(public readonly status:number, public readonly code:string){super(code);this.name="GatewayError";} }
export const MAX_BODY=384*1024;
export const FORWARD_HEADERS=["accept","content-type","cookie","origin","x-csrf-token","idempotency-key","if-match"] as const;
export const GATEWAY_TARGET="x-orchestra-target";
export const GATEWAY_FORWARDED="x-orchestra-forwarded";
export const GATEWAY_TRANSPORT_PATH="/api/index";
const MIRROR_SIGNATURE="x-orchestra-signature",MIRROR_INPUT="x-orchestra-signature-input";
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const kidPattern=/^[a-zA-Z0-9._-]{1,120}$/;
function nowSec(){return Math.floor(Date.now()/1000);}
function fail(reason="invalid_gateway"):never{throw new GatewayError(401,reason);}
export async function limitedBody(request:Request,limit=MAX_BODY):Promise<ArrayBuffer>{
 const declared=request.headers.get("content-length"); if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw new GatewayError(413,"payload_too_large");
 const reader=request.body?.getReader();if(!reader)return new ArrayBuffer(0); const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){void reader.cancel().catch(()=>{});throw new GatewayError(413,"payload_too_large");}chunks.push(value);}}finally{reader.releaseLock();}
 const result=new Uint8Array(size);let i=0;for(const c of chunks){result.set(c,i);i+=c.byteLength;}return result.buffer;
}
async function digest(bytes:ArrayBuffer){const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));return "sha-256=:"+btoa(String.fromCharCode(...hash))+":";}
function loopback(u:URL){return ["localhost","127.0.0.1","[::1]"].includes(u.hostname);}
function pinnedOrigin(raw:string|undefined,allowLoopback=false){
 try{const u=new URL(raw||"");if(raw!==u.origin||u.username||u.password||u.hash||u.search||u.pathname!=="/"||(u.protocol!=="https:"&&!(allowLoopback&&u.protocol==="http:"&&loopback(u))))throw Error();return u.origin;}
 catch{throw new GatewayError(503,"gateway_origin_unconfigured");}
}
function present(r:Request|Headers){const headers=r instanceof Headers?r:r.headers;return FORWARD_HEADERS.filter(x=>headers.has(x));}
function manifest(h:Headers){
 const raw=h.get(GATEWAY_FORWARDED);
 if(!raw||raw.length>256)return fail("gateway_manifest_invalid");
 const names=raw.split(",");
 const canonical=FORWARD_HEADERS.filter(n=>names.includes(n));
 if(!names.includes("accept")||canonical.join(",")!==raw)return fail("gateway_manifest_invalid");
 return canonical;
}
function components(r:Request){return ["@method","@authority","@path","@query","content-digest","x-orchestra-purpose","x-orchestra-client","x-orchestra-id",GATEWAY_TARGET,GATEWAY_FORWARDED,...present(r)];}
function routeOK(r:Request,purpose:Purpose){ const url=new URL(r.url);
 if(url.username||url.password||url.hash||url.search.length>8192||url.href.length>10000||/[\\%]/.test(url.pathname)||url.pathname.includes("//")||(url.protocol!=="https:"&&!(url.protocol==="http:"&&loopback(url))))return false;
 if(purpose==="jobs")return r.method==="POST"&&url.pathname==="/internal/jobs/wake"&&!url.search;
 return /^(?:GET|POST|PATCH|DELETE|PUT)$/.test(r.method)&&/^\/api\/v1(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(url.pathname);
}
function signaturePair(headers:Headers){
 const normal=headers.get("signature"),normalInput=headers.get("signature-input"),mirror=headers.get(MIRROR_SIGNATURE),mirrorInput=headers.get(MIRROR_INPUT);
 const sig=normal??mirror,input=normalInput??mirrorInput;
 // Only one "orch" signature is supported. Commas would represent duplicates
 // or extra structured-field members; reject rather than choose a version.
 if(!sig||!input||sig.length>512||input.length>4096||sig.includes(",")||input.includes(",")||
   !/^orch=:[A-Za-z0-9+/=]+:$/.test(sig)||!input.startsWith("orch=(")||
   (normal!==null&&mirror!==null&&normal!==mirror)||(normalInput!==null&&mirrorInput!==null&&normalInput!==mirrorInput))
   return fail("gateway_signature_headers_invalid");
 return {sig,input};
}
export async function signGatewayRequest(request:Request, opts:SignOptions):Promise<Request>{
 if(!routeOK(request,opts.purpose))throw new GatewayError(400,"invalid_gateway_route");
 if(!kidPattern.test(opts.keyId))throw new GatewayError(503,"gateway_unconfigured");
 const body=await limitedBody(request);const headers=new Headers();
 for(const name of FORWARD_HEADERS){const value=request.headers.get(name);if(value!==null)headers.set(name,value);}
 headers.set("accept",headers.get("accept")??"application/json");headers.set(GATEWAY_TARGET,request.url);headers.set(GATEWAY_FORWARDED,present(headers).join(","));
 headers.set("x-orchestra-purpose",opts.purpose);headers.set("x-orchestra-client",opts.clientIp);headers.set("x-orchestra-id",opts.requestId??crypto.randomUUID());headers.set("content-digest",await digest(body));
 const init:RequestInit={method:request.method,body:body.byteLength?body:undefined,headers,redirect:"manual"};
 const base=new Request(request.url,init);const key=await crypto.subtle.importKey("jwk",opts.privateKey,"Ed25519",false,["sign"]);
 const signer=webcrypto.signer(key);const created=opts.now??nowSec();
 const sig=await createSignature(base,{label:"orch",components:components(base),parameters:{alg:"ed25519",created,expires:created+60,keyid:opts.keyId,nonce:crypto.randomUUID(),tag:opts.purpose},signer});
 const signed=appendSignature(base.headers,sig);
 const pair=signaturePair(signed);signed.set(MIRROR_SIGNATURE,pair.sig);signed.set(MIRROR_INPUT,pair.input);
 return new Request(base.url,{...init,headers:signed});
}
/** The HTTP hop is always one fixed serverless function. The signed logical
 * URL is unchanged; the recipient reconstructs it and verifies before routing. */
export async function gatewayTransportRequest(signed:Request):Promise<Request>{
 if(signed.headers.get(GATEWAY_TARGET)!==signed.url)return fail("gateway_target_invalid");
 signaturePair(signed.headers);
 const body=await limitedBody(signed);
 return new Request(new URL(GATEWAY_TRANSPORT_PATH,signed.url),{method:signed.method,headers:signed.headers,body:body.byteLength?body:undefined,redirect:"manual"});
}
/** The returned request is still untrusted. Its URL is reconstructed only
 * from a signed target candidate, strictly pinned to deployment configuration;
 * the application must verify the RFC9421 envelope before business dispatch.
 * No Host, X-Forwarded-Host or provider rewrite header is trusted. */
export async function canonicalizeGatewayRequest(transport:Request,opts:TransportOptions):Promise<Request>{
 const raw=transport.headers.get(GATEWAY_TARGET);
 if(!raw||raw.length>10000)return fail("gateway_target_missing");
 const expected=pinnedOrigin(opts.expectedOrigin,opts.allowLoopback);
 const allowedTransport=opts.deploymentOrigin?pinnedOrigin(opts.deploymentOrigin,opts.allowLoopback):expected;
 let target:URL,observed:URL;
 try{target=new URL(raw);observed=new URL(transport.url);}catch{return fail("gateway_target_invalid");}
 if(raw!==target.href||target.origin!==expected||target.username||target.password||target.hash)return fail("gateway_target_invalid");
 if(observed.username||observed.password||observed.hash||(observed.origin!==expected&&observed.origin!==allowedTransport))return fail("gateway_transport_authority");
 const fixed=observed.pathname===GATEWAY_TRANSPORT_PATH;
 if(fixed){if(observed.search&&observed.search!==target.search)return fail("gateway_transport_route");}
 else if(observed.pathname!==target.pathname||observed.search!==target.search)return fail("gateway_transport_route");
 if(transport.headers.get("content-encoding")&&transport.headers.get("content-encoding")!=="identity")return fail("gateway_encoding_invalid");
 const purpose=transport.headers.get("x-orchestra-purpose");
 if(purpose!=="jobs"&&purpose!=="browser")return fail("gateway_envelope_invalid");
 const headers=new Headers();
 for(const name of manifest(transport.headers)){const value=transport.headers.get(name);if(value===null)return fail("gateway_forwarded_missing");headers.set(name,value);}
 for(const name of ["content-digest","x-orchestra-purpose","x-orchestra-client","x-orchestra-id",GATEWAY_TARGET,GATEWAY_FORWARDED]){
  const value=transport.headers.get(name);if(value===null)return fail("gateway_envelope_invalid");headers.set(name,value);
 }
 const pair=signaturePair(transport.headers);headers.set("signature",pair.sig);headers.set("signature-input",pair.input);
 const candidate=new Request(target,{method:transport.method,headers,redirect:"manual"});
 if(!routeOK(candidate,purpose))return fail("gateway_target_invalid");
 const body=await limitedBody(transport);
 return new Request(target,{method:transport.method,headers,body:body.byteLength?body:undefined,redirect:"manual"});
}
export async function verifyGatewayRequest(request:Request,opts:VerifyOptions):Promise<{clientIp:string;requestId:string}>{
 if(!routeOK(request,opts.purpose)||request.headers.get("x-orchestra-purpose")!==opts.purpose||request.headers.get(GATEWAY_TARGET)!==request.url)return fail("gateway_envelope_invalid");
 if(manifest(request.headers).join(",")!==present(request).join(","))return fail("gateway_manifest_invalid");
 signaturePair(request.headers);
 const clientIp=request.headers.get("x-orchestra-client")??"", requestId=request.headers.get("x-orchestra-id")??"";
 if(!uuid.test(requestId)||!clientIp||clientIp.length>80||![...clientIp].every(c=>/[a-zA-Z0-9:.\-]/.test(c)))return fail("gateway_metadata_invalid");
 let verified;try{
 verified=await verifySignature(request,{label:"orch",policy:{algorithms:["ed25519"],requiredComponents:components(request),requiredParameters:["created","expires","nonce","alg","keyid","tag"],maxAge:60,clockSkew:5,now:opts.now??nowSec(),validate(v){
 const {tag,nonce,created,expires}=v.parameters;return tag===opts.purpose&&typeof nonce==="string"&&uuid.test(nonce)&&typeof created==="number"&&typeof expires==="number"&&expires>=created&&expires-created<=60;
 }},async resolveVerifier(candidate){ const kid=candidate.parameters.keyid;
 if(typeof kid!=="string"||!kidPattern.test(kid)||!Object.hasOwn(opts.publicKeys,kid))return fail("gateway_key_invalid");
 const jwk=opts.publicKeys[kid];if(!jwk||jwk.d!==undefined||jwk.kty!=="OKP"||jwk.crv!=="Ed25519")return fail("gateway_key_invalid");
 return webcrypto.verifier(await crypto.subtle.importKey("jwk",jwk,"Ed25519",false,["verify"]));}});
 }catch{return fail("gateway_signature_invalid");}
 // Verify signature before reading application bytes. Clone leaves one bounded body for the router.
 if(await digest(await limitedBody(request.clone()))!==request.headers.get("content-digest"))return fail("gateway_digest_invalid");
 const nonceKey=opts.purpose+":"+String(verified.parameters.keyid)+":"+String(verified.parameters.nonce);
 let acquired=false;try{acquired=await opts.claimNonce(nonceKey,120);}catch{throw new GatewayError(503,"replay_store_unavailable");}
 if(!acquired)return fail("gateway_replay");return {clientIp,requestId};
}
