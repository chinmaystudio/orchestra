import {test} from "node:test";
import assert from "node:assert/strict";
import {AgentError,OPENROUTER_MODEL,OPENROUTER_MODELS,createOpenRouterAdapter,createConfiguredAdapter} from "../src/index.js";
const req={messages:[{role:"user" as const,content:"Return JSON for a synthetic test"}], maxOutputTokens:80,signal:new AbortController().signal};
const sample=(model:string)=>({model,choices:[{finish_reason:"stop",message:{role:"assistant",content:"{}",reasoning:"ignored"}}],usage:{prompt_tokens:5,completion_tokens:7,cost:0}});
test("OpenRouter is pinned, free-only, private, no tools or fallback; exact meters",async()=>{
  for(const model of OPENROUTER_MODELS){
    const adapter=createOpenRouterAdapter({token:"synthetic-test-token",model,billingMode:"free-only",fetcher:async(url,init)=>{
      assert.equal(String(url),"https://openrouter.ai/api/v1/chat/completions");assert.equal(init?.redirect,"error");
      const b=JSON.parse(String(init?.body));assert.equal(b.model,model);assert.equal(b.max_tokens,80);
      assert.deepEqual(b.provider,{allow_fallbacks:false,require_parameters:true,data_collection:"deny",zdr:true,max_price:{prompt:0,completion:0,request:0,image:0}});
      assert.deepEqual(b.plugins,[]);assert.equal(b.models,undefined);assert.equal(b.tools,undefined);
      assert.deepEqual(b.response_format,{type:"json_object"});assert.deepEqual(b.reasoning,{effort:"low",exclude:true});
      return Response.json(sample(model));
    }});
    assert.deepEqual(await adapter.generate(req),{content:"{}",inputTokens:5,outputTokens:7});
  }
});
test("OpenRouter paid, unreviewed or unknown cost/output never accepted",async()=>{
  for(const model of ["openai/gpt-5","openrouter/auto","openrouter/free","nvidia/nemotron-3.5-lightning","nvidia/nemotron-3.5-lightning:free","google/gemma-4-26b-a4b-it:free","unknown/anything:free"]){
    assert.throws(()=>createOpenRouterAdapter({token:"test",model,billingMode:"free-only"}),AgentError);
  }
  const bad=[{...sample(OPENROUTER_MODEL),model:"openai/gpt-5"},
    {...sample(OPENROUTER_MODEL),usage:{prompt_tokens:5,completion_tokens:7,cost:0.001}},
    {...sample(OPENROUTER_MODEL),usage:{prompt_tokens:5,completion_tokens:7}},
    {...sample(OPENROUTER_MODEL),choices:[{finish_reason:"length",message:{role:"assistant",content:"{"}}]},
    {...sample(OPENROUTER_MODEL),choices:[{finish_reason:"stop",message:{role:"assistant",content:"{}",tool_calls:[{function:{name:"send"}}]}}]}];
  for(const result of bad){const a=createOpenRouterAdapter({token:"test",billingMode:"free-only",fetcher:async()=>Response.json(result)});await assert.rejects(a.generate(req),e=>e instanceof AgentError&&e.code==="invalid_output");}
});
test("OpenRouter requires explicit free-only config, respects rate limits and refuses payment",async()=>{
  assert.throws(()=>createConfiguredAdapter(OPENROUTER_MODEL,{ORCHESTRA_MODEL_PROVIDER:"openrouter",ORCHESTRA_OPENROUTER_API_KEY:"test"}),AgentError);
  assert.throws(()=>createOpenRouterAdapter({token:"test token",billingMode:"free-only"}),AgentError);
  assert.equal(createConfiguredAdapter(OPENROUTER_MODEL,{ORCHESTRA_MODEL_PROVIDER:"openrouter",ORCHESTRA_OPENROUTER_API_KEY:"synthetic-test",ORCHESTRA_OPENROUTER_BILLING_MODE:"free-only"}).provider,"openrouter");
  for(const [status,code] of [[402,"budget"],[429,"provider_rate_limited"],[403,"config"]] as const){
    const a=createOpenRouterAdapter({token:"test",billingMode:"free-only",fetcher:async()=>new Response(null,{status})});
    await assert.rejects(a.generate(req),e=>e instanceof AgentError&&e.code===code);
  }
});

test("OpenRouter honors numeric retry-after and conservative missing hint",async()=>{
 for(const [headers,expected] of [[{"retry-after":"5"},5000],[{},30000],[{"retry-after":"99999999"},86400001]] as const){
  const a=createOpenRouterAdapter({token:"test",billingMode:"free-only",fetcher:async()=>new Response(null,{status:429,headers:headers as Record<string,string>})});
  await assert.rejects(a.generate(req),e=>e instanceof AgentError&&e.code==="provider_rate_limited"&&e.retryAfterMs===expected);
 }
});
