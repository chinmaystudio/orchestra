import {FORWARD_HEADERS,GatewayError,limitedBody,signGatewayRequest,gatewayTransportRequest,type Purpose} from "@orchestra/contracts/gateway";
interface Env { ASSETS:{fetch(input:Request):Promise<Response>}; PUBLIC_ORIGIN:string; API_ORIGIN:string; DEPLOYMENT_ENV:"development"|"staging"|"production"; GATEWAY_PRIVATE_JWK:string; GATEWAY_KEY_ID:string; JOBS_PRIVATE_JWK:string; JOBS_KEY_ID:string; }
interface Ctx {waitUntil(p:Promise<unknown>):void;}
const security:Record<string,string>={
 "x-content-type-options":"nosniff","x-frame-options":"DENY","referrer-policy":"no-referrer","permissions-policy":"camera=(), microphone=(), geolocation=(), payment=()",
 "content-security-policy":"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'; manifest-src 'self'; worker-src 'self'",
};
function harden(res:Response,tls:boolean,privateData:boolean){const h=new Headers(res.headers);for(const [k,v] of Object.entries(security))h.set(k,v);for(const k of [...h.keys()])if(k.startsWith("access-control-")||k==="server"||k==="x-powered-by")h.delete(k);if(tls)h.set("strict-transport-security","max-age=31536000");if(privateData)h.set("cache-control","private, no-store");return new Response(res.body,{status:res.status,headers:h});}
function error(status:number,code:string,id:string){return Response.json({error:{code,message:status===503?"Service temporarily unavailable.":"Request could not be completed.",requestId:id}},{status,headers:{"cache-control":"private, no-store"}});}
function fixedOrigin(text:string,dev:boolean){const u=new URL(text);if(u.username||u.password||u.search||u.hash||u.pathname!=="/"||(u.protocol!=="https:"&&!(dev&&u.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(u.hostname))))throw new GatewayError(503,"invalid_service_configuration");return u.origin;}
function apiPath(path:string){return path==="/api"||path.startsWith("/api/")||/^\/api(?:%|\\)/i.test(path);}
async function forward(input:Request,env:Env,purpose:Purpose,requestId:string,ip:string,transport:typeof fetch):Promise<Response>{
 const dev=env.DEPLOYMENT_ENV==="development",u=new URL(input.url),upstream=fixedOrigin(env.API_ORIGIN,dev);const h=new Headers();
 for(const name of FORWARD_HEADERS){const v=input.headers.get(name);if(v!==null)h.set(name,v);}
 if(input.headers.get("content-encoding")&&input.headers.get("content-encoding")!=="identity")return error(415,"unsupported_encoding",requestId);
 const data=await limitedBody(input);const unsigned=new Request(upstream+u.pathname+u.search,{method:input.method,headers:h,body:data.byteLength?data:undefined,redirect:"manual"});
 const jobs=purpose==="jobs";const jwk=JSON.parse(jobs?env.JOBS_PRIVATE_JWK:env.GATEWAY_PRIVATE_JWK);
 const signed=await signGatewayRequest(unsigned,{purpose,requestId,clientIp:ip,keyId:jobs?env.JOBS_KEY_ID:env.GATEWAY_KEY_ID,privateKey:jwk});
 const res=await transport(await gatewayTransportRequest(signed),{redirect:"manual",signal:AbortSignal.timeout(24000)});
 // The email/password sign-in exchange occurs entirely within the API. No API redirect or Location header is valid.
 if(res.status>=300&&res.status<400)return error(502,"invalid_origin_redirect",requestId);
 if(res.headers.get("content-type")?.includes("text/html"))return error(502,"unexpected_origin_type",requestId);
 const outgoing=new Headers();for(const name of ["content-type","retry-after","content-disposition","etag"]){const v=res.headers.get(name);if(v!==null)outgoing.set(name,v);}for(const cookie of res.headers.getSetCookie())outgoing.append("set-cookie",cookie);
 outgoing.set("x-request-id",requestId);outgoing.set("cache-control","private, no-store");return new Response(res.body,{status:res.status,headers:outgoing});
}
export function createWorker(transport:typeof fetch=fetch){return {async fetch(request:Request,env:Env):Promise<Response>{
 const u=new URL(request.url),tls=u.protocol==="https:",id=crypto.randomUUID(),dev=env.DEPLOYMENT_ENV==="development";
 try{
 if(u.origin!==fixedOrigin(env.PUBLIC_ORIGIN,dev))return harden(error(404,"not_found",id),tls,true);
 if(u.pathname==="/internal"||u.pathname.startsWith("/internal/"))return harden(error(404,"not_found",id),tls,true);
 if(apiPath(u.pathname)){
 if(!/^\/api\/v1\/(?:auth|session|sessions|workspaces|invitations|passkeys)(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(u.pathname))return harden(error(404,"not_found",id),tls,true);
 if(/^\/api\/v1\/auth(?:\/|$)/.test(u.pathname)&&!["/api/v1/auth/login","/api/v1/auth/logout"].includes(u.pathname))return harden(error(404,"not_found",id),tls,true);
 if(/^\/api\/v1\/auth\/(?:login|logout)$/.test(u.pathname)&&request.method!=="POST")return harden(error(405,"method_not_allowed",id),tls,true);
 if(!["GET","POST","PUT","PATCH","DELETE"].includes(request.method))return harden(error(405,"method_not_allowed",id),tls,true);
 const ip=request.headers.get("cf-connecting-ip")??(dev?"127.0.0.1":"");if(!ip)return harden(error(503,"client_metadata_unavailable",id),tls,true);
 const res=await forward(request,env,"browser",id,ip,transport);return harden(res,tls,true);
 }
 if(!["GET","HEAD"].includes(request.method))return harden(error(405,"method_not_allowed",id),tls,true);
 const res=await env.ASSETS.fetch(request);const out=harden(res,tls,false);
 out.headers.set("cache-control",/^\/assets\/[\w.-]+-[\w-]{8,}\.[a-z0-9]+$/.test(u.pathname)?"public, max-age=31536000, immutable":"no-cache");return out;
 }catch(e){return harden(error(e instanceof GatewayError?e.status:503,e instanceof GatewayError?e.code:"service_unavailable",id),tls,true);}
 }, scheduled(_event:unknown,env:Env,ctx:Ctx){ctx.waitUntil((async()=>{const r=await forward(new Request(fixedOrigin(env.PUBLIC_ORIGIN,env.DEPLOYMENT_ENV==="development")+"/internal/jobs/wake",{method:"POST"}),env,"jobs",crypto.randomUUID(),"scheduler",transport);if(!r.ok)throw Error("ORCHESTRA_QUEUE_WAKE_FAILED");})());}};}
export default createWorker();
