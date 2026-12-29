import test from "node:test";import assert from "node:assert/strict";
import {signGatewayRequest, verifyGatewayRequest, GatewayError, limitedBody, gatewayTransportRequest, canonicalizeGatewayRequest, GATEWAY_TARGET, GATEWAY_FORWARDED, GATEWAY_TRANSPORT_PATH} from "../src/gateway";
const pair=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
const priv=await crypto.subtle.exportKey("jwk",pair.privateKey);const pub=await crypto.subtle.exportKey("jwk",pair.publicKey);
const now=1700000000; const url="https://origin.example/api/v1/workspaces/abc/projects?take=1";
const source=()=>new Request(url,{method:"POST",headers:{"content-type":"application/json",origin:"https://app.example",cookie:"s=demo","x-csrf-token":"example"},body:'{"name":"A"}'});
const create=()=>signGatewayRequest(source(),{purpose:"browser",keyId:"test",privateKey:priv,clientIp:"127.0.0.1",now});
const options=()=>({purpose:"browser" as const,publicKeys:{test:pub},claimNonce:async()=>true,now});
test("wire round trip preserves request bytes and verifies metadata",async()=>{const signed=await create();const meta=await verifyGatewayRequest(signed,options());assert.equal(meta.clientIp,"127.0.0.1");assert.equal(await signed.text(),'{"name":"A"}');assert.match(signed.headers.get("signature-input")! ,/ed25519/);});
test("unsigned request is not an authenticated request",async()=>{await assert.rejects(verifyGatewayRequest(source(),options()),(e)=>e instanceof GatewayError&&e.status===401);});
test("separate job and browser envelopes; expiry and replay follow contract",async()=>{const signed=await create();await assert.rejects(verifyGatewayRequest(signed.clone(),{...options(),purpose:"jobs"}));await assert.rejects(verifyGatewayRequest(signed.clone(),{...options(),now:now+121}));const seen=new Set<string>();const opts={...options(),claimNonce:async(key:string,ttl:number)=>{assert.ok(ttl>=60);if(seen.has(key))return false;seen.add(key);return true;}};await verifyGatewayRequest(signed.clone(),opts);await assert.rejects(verifyGatewayRequest(signed.clone(),opts));});
test("data, route and application context are bound to the envelope",async()=>{const signed=await create();for(const variant of ["bytes","query","origin","csrf","cookie","metadata"]){const headers=new Headers(signed.headers);if(variant==="origin")headers.set("origin","https://other.example");if(variant==="csrf")headers.set("x-csrf-token","other");if(variant==="cookie")headers.set("cookie","a=b");if(variant==="metadata")headers.set("x-orchestra-client","another");const r=new Request(variant==="query"?url+"0":url,{method:"POST",headers,body:variant==="bytes"?"new":await signed.clone().text()});await assert.rejects(verifyGatewayRequest(r,options()));}});
test("unknown rotation key and absent replay storage fail closed",async()=>{const r=await create();await assert.rejects(verifyGatewayRequest(r.clone(),{...options(),publicKeys:{}}));await assert.rejects(verifyGatewayRequest(r,{...options(),claimNonce:async()=>{throw Error("unavailable");}}),(e)=>e instanceof GatewayError&&e.status===503);});
test("bounded frame consumption",async()=>{await assert.rejects(limitedBody(new Request(url,{method:"POST",body:new Uint8Array(9)}),8),(e)=>e instanceof GatewayError&&e.status===413);});

const pinned="https://origin.example",deployment="https://deployment.example";
const transportOptions={expectedOrigin:pinned,deploymentOrigin:deployment};
const fixedURL=pinned+GATEWAY_TRANSPORT_PATH;
const rewrite=async(r:Request,target=fixedURL,headers=new Headers(r.headers),method=r.method,body?:string)=>new Request(target,{method,headers,body:method==="GET"?undefined:body??await r.clone().text()});
test("fixed transport preserves a signed logical target and forwarded manifest despite provider URL rewrite and stripped Signature fields",async()=>{
 const signed=await create();const sent=await gatewayTransportRequest(signed.clone());
 assert.equal(sent.url,fixedURL);assert.equal(sent.headers.get(GATEWAY_TARGET),url);
 const h=new Headers(sent.headers);h.delete("signature");h.delete("signature-input");
 // Host-like fields are never used to choose the logical authority.
 h.set("x-forwarded-host","attacker.example");
 const rewritten=await rewrite(sent,deployment+GATEWAY_TRANSPORT_PATH,h);
 const canonical=await canonicalizeGatewayRequest(rewritten,transportOptions);
 assert.equal(canonical.url,url);assert.equal(canonical.headers.get("x-forwarded-host"),null);
 assert.equal((await verifyGatewayRequest(canonical,options())).clientIp,"127.0.0.1");
 assert.equal(await canonical.text(),'{"name":"A"}');
});
test("canonical target, method, query, header and body changes fail before replay consumption",async()=>{
 const sent=await gatewayTransportRequest(await create());let consumed=0;
 const verification={...options(),claimNonce:async()=>{consumed++;return true;}};
 const attack=async(change:(h:Headers)=>void,actual=fixedURL,m="POST",body?:string)=>{
  const h=new Headers(sent.headers);change(h);
  await assert.rejects(async()=>verifyGatewayRequest(await canonicalizeGatewayRequest(await rewrite(sent,actual,h,m,body),transportOptions),verification));
 };
 await attack(h=>h.delete(GATEWAY_TARGET));
 await attack(h=>h.set(GATEWAY_TARGET,url.replace("take=1","take=2")));
 await attack(h=>h.set(GATEWAY_TARGET,url.replace("origin.example","other.example")));
 await attack(h=>h.set(GATEWAY_TARGET,url.replace("/projects","/tasks")));
 await attack(h=>h.set(GATEWAY_FORWARDED,"accept"));
 await attack(h=>h.set("origin","https://wrong.example"));
 await attack(h=>h.set("cookie","s=other"));
 await attack(h=>h.set("x-orchestra-signature","orch=:AAAA:"));
 await attack(h=>h.append("signature",h.get("signature")!));
 await attack(h=>h.append("signature-input",h.get("signature-input")!));
 await attack(h=>h.append(GATEWAY_TARGET,url));
 await attack(h=>h.append(GATEWAY_FORWARDED,h.get(GATEWAY_FORWARDED)!));
 await attack(()=>{},"https://wrong.example"+GATEWAY_TRANSPORT_PATH);
 await attack(()=>{},pinned+"/api/v1/session");
 await attack(()=>{},fixedURL+"?wrong=1");
 await attack(()=>{},fixedURL,"PATCH");
 await attack(()=>{},fixedURL,"POST","tampered");
 assert.equal(consumed,0);
});
test("direct canonical gateway requests allowed, but undeclared transport-injected cookie or Origin is not forwarded",async()=>{
 const signed=await signGatewayRequest(new Request(pinned+"/api/v1/session"),{purpose:"browser",keyId:"test",privateKey:priv,clientIp:"127.0.0.1",now});
 const canonical=await canonicalizeGatewayRequest(signed.clone(),transportOptions);
 await verifyGatewayRequest(canonical,options());
 const sent=await gatewayTransportRequest(signed);
 const headers=new Headers(sent.headers);headers.set("cookie","s=forgery");headers.set("origin","https://other.example");
 const reconstructed=await canonicalizeGatewayRequest(new Request(fixedURL,{headers}),transportOptions);
 assert.equal(reconstructed.headers.get("cookie"),null);assert.equal(reconstructed.headers.get("origin"),null);
 await verifyGatewayRequest(reconstructed,options());
});
test("same nonce rejected across transport alias and direct canonical logical route; separate jobs purpose",async()=>{
 const s=await create();const nonce=new Set<string>(),verification={...options(),claimNonce:async(k:string)=>{if(nonce.has(k))return false;nonce.add(k);return true;}};
 const sent=await gatewayTransportRequest(s.clone());
 const direct=await canonicalizeGatewayRequest(s.clone(),transportOptions);
 await verifyGatewayRequest(direct,verification);
 await assert.rejects(verifyGatewayRequest(await canonicalizeGatewayRequest(sent,transportOptions),verification));
 const job=await signGatewayRequest(new Request(pinned+"/internal/jobs/wake",{method:"POST"}),{purpose:"jobs",keyId:"test",privateKey:priv,clientIp:"scheduler",now});
 const logical=await canonicalizeGatewayRequest(await gatewayTransportRequest(job),transportOptions);
 assert.equal(logical.url,pinned+"/internal/jobs/wake");
 await verifyGatewayRequest(logical.clone(),{...options(),purpose:"jobs"});
 await assert.rejects(verifyGatewayRequest(logical.clone(),options()));
});
