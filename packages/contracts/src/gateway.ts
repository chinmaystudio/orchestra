/** Server/Worker only. RFC 9421 signatures via Cloudflare's http-message-sig. */
import { appendSignature, createSignature, verifySignature, webcrypto } from "http-message-sig";
export type Purpose="browser"|"jobs";
export interface SignOptions { purpose:Purpose; keyId:string; privateKey:JsonWebKey; clientIp:string; requestId?:string; now?:number; }
export interface VerifyOptions { purpose:Purpose; publicKeys:Record<string,JsonWebKey>; claimNonce:(scopedKey:string,ttlSeconds:number)=>Promise<boolean>; now?:number; }
export class GatewayError extends Error { constructor(public readonly status:number, public readonly code:string){super(code);this.name="GatewayError";} }
export const MAX_BODY=384*1024; // includes JSON encoding overhead for a 256 KiB text attachment.
export const FORWARD_HEADERS=["accept","content-type","cookie","origin","x-csrf-token","idempotency-key","if-match"] as const;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const kidPattern=/^[a-zA-Z0-9._-]{1,120}$/;
function nowSec(){return Math.floor(Date.now()/1000);}
function fail():never{throw new GatewayError(401,"invalid_gateway");}
export async function limitedBody(request:Request,limit=MAX_BODY):Promise<ArrayBuffer>{
 const declared=request.headers.get("content-length"); if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw new GatewayError(413,"payload_too_large");
 const reader=request.body?.getReader();if(!reader)return new ArrayBuffer(0); const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){void reader.cancel().catch(()=>{});throw new GatewayError(413,"payload_too_large");}chunks.push(value);}}finally{reader.releaseLock();}
 const result=new Uint8Array(size);let i=0;for(const c of chunks){result.set(c,i);i+=c.byteLength;}return result.buffer;
}
async function digest(bytes:ArrayBuffer){const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));return "sha-256=:"+btoa(String.fromCharCode(...hash))+":";}
function components(r:Request){return ["@method","@authority","@path","@query","content-digest","x-orchestra-purpose","x-orchestra-client","x-orchestra-id",...FORWARD_HEADERS.filter(x=>r.headers.has(x))];}
function routeOK(r:Request,purpose:Purpose){ const url=new URL(r.url);
 if(url.username||url.password||url.hash||url.search.length>8192||/[\\%]/.test(url.pathname)||url.pathname.includes("//"))return false;
 if(purpose==="jobs")return r.method==="POST"&&url.pathname==="/internal/jobs/wake"&&!url.search;
 return /^(?:GET|POST|PATCH|DELETE|PUT)$/.test(r.method)&&/^\/api\/v1(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(url.pathname);
}
export async function signGatewayRequest(request:Request, opts:SignOptions):Promise<Request>{
 if(!routeOK(request,opts.purpose))throw new GatewayError(400,"invalid_gateway_route");
 if(!kidPattern.test(opts.keyId))throw new GatewayError(503,"gateway_unconfigured");
 const body=await limitedBody(request);const headers=new Headers();
 for(const name of FORWARD_HEADERS){const value=request.headers.get(name);if(value!==null)headers.set(name,value);}
 headers.set("accept",headers.get("accept")??"application/json");
 headers.set("x-orchestra-purpose",opts.purpose);headers.set("x-orchestra-client",opts.clientIp);headers.set("x-orchestra-id",opts.requestId??crypto.randomUUID());headers.set("content-digest",await digest(body));
 const init:RequestInit={method:request.method,body:body.byteLength?body:undefined,headers,redirect:"manual"};
 const base=new Request(request.url,init);const key=await crypto.subtle.importKey("jwk",opts.privateKey,"Ed25519",false,["sign"]);
 const signer=webcrypto.signer(key);const created=opts.now??nowSec();
 const sig=await createSignature(base,{label:"orch",components:components(base),parameters:{alg:"ed25519",created,expires:created+60,keyid:opts.keyId,nonce:crypto.randomUUID(),tag:opts.purpose},signer});
 return new Request(base.url,{...init,headers:appendSignature(base.headers,sig)});
}
export async function verifyGatewayRequest(request:Request,opts:VerifyOptions):Promise<{clientIp:string;requestId:string}>{
 if(!routeOK(request,opts.purpose)||request.headers.get("x-orchestra-purpose")!==opts.purpose||!request.headers.get("signature")||!request.headers.get("signature-input"))return fail();
 const clientIp=request.headers.get("x-orchestra-client")??"", requestId=request.headers.get("x-orchestra-id")??"";
 if(!uuid.test(requestId)||!clientIp||clientIp.length>80||![...clientIp].every(c=>/[a-zA-Z0-9:.\-]/.test(c)))return fail();
 let verified;try{
 verified=await verifySignature(request,{label:"orch",policy:{algorithms:["ed25519"],requiredComponents:components(request),requiredParameters:["created","expires","nonce","alg","keyid","tag"],maxAge:60,clockSkew:5,now:opts.now??nowSec(),validate(v){
 const {tag,nonce,created,expires}=v.parameters;return tag===opts.purpose&&typeof nonce==="string"&&uuid.test(nonce)&&typeof created==="number"&&typeof expires==="number"&&expires>=created&&expires-created<=60;
 }},async resolveVerifier(candidate){ const kid=candidate.parameters.keyid;
 if(typeof kid!=="string"||!kidPattern.test(kid)||!Object.hasOwn(opts.publicKeys,kid))return fail();
 const jwk=opts.publicKeys[kid];if(!jwk||jwk.d!==undefined||jwk.kty!=="OKP"||jwk.crv!=="Ed25519")return fail();
 return webcrypto.verifier(await crypto.subtle.importKey("jwk",jwk,"Ed25519",false,["verify"]));}});
 }catch{return fail();}
 // Verify signature before reading application bytes. Clone leaves one bounded body for the router.
 if(await digest(await limitedBody(request.clone()))!==request.headers.get("content-digest"))return fail();
 const nonceKey=opts.purpose+":"+String(verified.parameters.keyid)+":"+String(verified.parameters.nonce);
 let acquired=false;try{acquired=await opts.claimNonce(nonceKey,120);}catch{throw new GatewayError(503,"replay_store_unavailable");}
 if(!acquired)return fail();return {clientIp,requestId};
}
