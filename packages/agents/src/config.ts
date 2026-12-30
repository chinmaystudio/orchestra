import {AgentError,WORKERS_MODEL,OLLAMA_MODEL,isOpenRouterModel} from "./schema.js";
import {createWorkersAIAdapter,createOllamaAdapter,createOpenRouterAdapter} from "./providers.js";
export function createConfiguredAdapter(model:string,env:Readonly<Record<string,string|undefined>>=process.env){
  if(env.ORCHESTRA_MODEL_PROVIDER==="openrouter"&&isOpenRouterModel(model)&&env.ORCHESTRA_OPENROUTER_BILLING_MODE==="free-only"){
    return createOpenRouterAdapter({token:env.ORCHESTRA_OPENROUTER_API_KEY??"",model,billingMode:"free-only"});
  }
  if(env.ORCHESTRA_MODEL_PROVIDER==="workers-ai"&&model===WORKERS_MODEL&&env.ORCHESTRA_CF_BILLING_MODE==="free-account"){
    return createWorkersAIAdapter({accountId:env.ORCHESTRA_CF_ACCOUNT_ID??"",token:env.ORCHESTRA_CF_AI_TOKEN??"",model,billingMode:"free-account"});
  }
  if(env.ORCHESTRA_MODEL_PROVIDER==="ollama"&&model===OLLAMA_MODEL){
    if(env.ORCHESTRA_OLLAMA_GATEWAY){
      return createOllamaAdapter({mode:"private-gateway",gatewayOrigin:env.ORCHESTRA_OLLAMA_GATEWAY,gatewayToken:env.ORCHESTRA_OLLAMA_GATEWAY_TOKEN,allowedGatewayHosts:[env.ORCHESTRA_OLLAMA_GATEWAY_HOST??""],model});
    }
    return createOllamaAdapter({mode:"local",model});
  }
  throw new AgentError("config");
}
