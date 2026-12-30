import { AgentError, OLLAMA_MODEL, WORKERS_MODEL, OPENROUTER_MODEL, isOpenRouterModel, MAX_PROVIDER_RETRY_MS, resultJsonSchema } from "./schema.js";
import type {ModelAdapter,ModelRequest,ModelResponse} from "./schema.js";
import { z } from "zod";

const MAX_BODY=128*1024;
const count=z.number().int().nonnegative().max(1_000_000).optional();
const cfResult=z.object({success:z.literal(true),result:z.object({response:z.union([z.string(),z.record(z.string(),z.unknown())]),usage:z.object({prompt_tokens:count,completion_tokens:count}).optional()})});
const ollamaResult=z.object({done:z.literal(true),message:z.object({role:z.literal("assistant"),content:z.string()}),prompt_eval_count:count,eval_count:count});
type FetchLike = typeof globalThis.fetch;
// A missing or malformed hint never causes an immediate retry. Extremely long
// delays are represented by a sentinel that prevents automatic retries.
function rateLimitDelay(header:string|null):number{
  if(!header)return 30_000;
  const seconds=/^\d+$/.test(header.trim())?Number(header.trim()):null;
  const ms=seconds===null?Date.parse(header)-Date.now():seconds*1000;
  if(!Number.isFinite(ms))return 30_000;
  return ms>MAX_PROVIDER_RETRY_MS?MAX_PROVIDER_RETRY_MS+1:Math.max(5000,Math.ceil(ms));
}

async function post(url:URL,headers:Record<string,string>,body:unknown,signal:AbortSignal,fetcher:FetchLike){
  if(signal.aborted) throw new AgentError("cancelled");
  let r:Response;
  try {r=await fetcher(url,{method:"POST",redirect:"error",headers:{"content-type":"application/json",...headers},body:JSON.stringify(body),signal});}
  catch {throw new AgentError("uncertain_provider");}
  if(!r.ok){await r.body?.cancel().catch(()=>{}); if(r.status===429)throw new AgentError("provider_rate_limited",rateLimitDelay(r.headers.get("retry-after"))); if(r.status===402)throw new AgentError("budget"); if(r.status===401||r.status===403||r.status===404)throw new AgentError("config"); if(r.status>=500||r.status===408)throw new AgentError("uncertain_provider"); throw new AgentError("invalid_output");}
  if(!r.body || Number(r.headers.get("content-length"))>MAX_BODY){await r.body?.cancel().catch(()=>{});throw new AgentError("invalid_output");}
  const reader=r.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});let n=0, text="";
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>MAX_BODY){await reader.cancel();throw new AgentError("invalid_output");}text+=decoder.decode(value,{stream:true});}
    text+=decoder.decode();return JSON.parse(text) as unknown;
  } catch(e){if(e instanceof AgentError)throw e;throw new AgentError("invalid_output");}finally{reader.releaseLock();}
}
const permitted=(model:string,allowed:readonly string[],pattern:RegExp)=>{if(!allowed.includes(model)||!pattern.test(model))throw new AgentError("config");};
export function createWorkersAIAdapter(opts:{accountId:string;token:string;model?:string;allowedModels?:readonly string[];billingMode:"free-account";fetcher?:FetchLike}):ModelAdapter {
  // Operator must independently verify the account is Workers Free, dedicated and not configured for prepaid/paid inference.
  // This declaration is not a provider-side spending guard; execution additionally needs an atomic workspace budget.
  const model=opts.model??WORKERS_MODEL;
  permitted(model,opts.allowedModels??[WORKERS_MODEL],/^@cf\/[a-z0-9-]+\/[a-z0-9._-]+$/);
  if(opts.billingMode!=="free-account"|| !/^[a-fA-F0-9]{32}$/.test(opts.accountId)||(!opts.token||/[\r\n]/.test(opts.token)))throw new AgentError("config");
  const endpoint=new URL("https://api.cloudflare.com/client/v4/accounts/"+opts.accountId+"/ai/run/"+model);
  return {provider:"workers-ai",model,async generate(req:ModelRequest):Promise<ModelResponse>{
    const wire=await post(endpoint,{authorization:"Bearer "+opts.token},{messages:req.messages,max_tokens:req.maxOutputTokens,stream:false,temperature:0.2,guided_json:resultJsonSchema},req.signal,opts.fetcher??fetch);
    const result=cfResult.safeParse(wire);if(!result.success)throw new AgentError("invalid_output");
    const v=result.data.result;return {content:typeof v.response==="string"?v.response:JSON.stringify(v.response),inputTokens:v.usage?.prompt_tokens,outputTokens:v.usage?.completion_tokens};
  }};
}
/** Pinned free models only. No external tools, plugins, paid fallbacks or unpriced results. */
export function createOpenRouterAdapter(opts:{token:string;model?:string;billingMode:"free-only";fetcher?:FetchLike}):ModelAdapter {
  const model=opts.model??OPENROUTER_MODEL;
  if(opts.billingMode!=="free-only"||!isOpenRouterModel(model)||!opts.token||/[\s]/.test(opts.token))throw new AgentError("config");
  const endpoint=new URL("https://openrouter.ai/api/v1/chat/completions");
  const meter=z.number().int().nonnegative().max(1_000_000);
  const resultSchema=z.object({
    model:z.literal(model),error:z.undefined().optional(),
    choices:z.array(z.object({finish_reason:z.literal("stop"),error:z.undefined().optional(),message:z.object({
      role:z.literal("assistant"),content:z.string().min(1),tool_calls:z.array(z.unknown()).max(0).optional()
    })})).length(1),
    usage:z.object({prompt_tokens:meter,completion_tokens:meter,cost:z.literal(0)})
  });
  return {provider:"openrouter",model,async generate(req:ModelRequest):Promise<ModelResponse>{
    const wire=await post(endpoint,{authorization:"Bearer "+opts.token},{
      model,messages:req.messages,max_tokens:req.maxOutputTokens,stream:false,n:1,temperature:0.2,
      provider:{allow_fallbacks:false,require_parameters:true,data_collection:"deny",zdr:true,max_price:{prompt:0,completion:0,request:0,image:0}},
      plugins:[],
      response_format:{type:"json_object"},reasoning:{effort:"low",exclude:true}
    },req.signal,opts.fetcher??fetch);
    const result=resultSchema.safeParse(wire);
    if(!result.success)throw new AgentError("invalid_output");
    const {choices,usage}=result.data;
    return {content:choices[0]!.message.content,inputTokens:usage.prompt_tokens,outputTokens:usage.completion_tokens};
  }};
}
export function createOllamaAdapter(opts:{mode:"local"|"private-gateway";gatewayOrigin?:string;gatewayToken?:string;allowedGatewayHosts?:readonly string[];model?:string;allowedModels?:readonly string[];fetcher?:FetchLike}):ModelAdapter {
  const model=opts.model??OLLAMA_MODEL;
  permitted(model,opts.allowedModels??[OLLAMA_MODEL],/^[a-zA-Z0-9_.-]+:[a-zA-Z0-9_.-]+$/);
  let url:URL;let headers:Record<string,string>={};
  if(opts.mode==="local"){
    if(process.env.VERCEL||process.env.NODE_ENV==="production"||opts.gatewayOrigin||opts.gatewayToken)throw new AgentError("config");
    url=new URL("http://127.0.0.1:11434/api/chat");
  }else{
    let origin:URL;try{origin=new URL(opts.gatewayOrigin??"");}catch{throw new AgentError("config");}
    if(opts.mode!=="private-gateway"||origin.protocol!=="https:"||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=="/"||origin.port||!opts.allowedGatewayHosts?.includes(origin.hostname)||origin.hostname==="localhost"||!/[a-z]/i.test(origin.hostname)|| !opts.gatewayToken || /[\r\n]/.test(opts.gatewayToken))throw new AgentError("config");
    url=new URL("/api/chat",origin);headers={authorization:"Bearer "+opts.gatewayToken};
  }
  return {provider:"ollama",model,async generate(req:ModelRequest):Promise<ModelResponse>{
    const wire=await post(url,headers,{model,messages:req.messages,format:resultJsonSchema,stream:false,think:false,options:{temperature:0.2,num_predict:req.maxOutputTokens}},req.signal,opts.fetcher??fetch);
    const result=ollamaResult.safeParse(wire);if(!result.success)throw new AgentError("invalid_output");
    const v=result.data;return {content:v.message.content,inputTokens:v.prompt_eval_count,outputTokens:v.eval_count};
  }};
}
