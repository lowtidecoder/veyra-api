import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{handleWorkerRequest} from '../worker.mjs';
const base='https://support.example.com';
const body=question=>JSON.stringify({question});
const allowed=()=>({limit:async()=>({success:true})});
const settings=()=>({LOOKUP_LOCATION_RATE:allowed(),LOOKUP_CLIENT_RATE:allowed()});
const post=(data,options={})=>new Request(base+'/v1/lookup',{method:'POST',headers:{'content-type':'application/json'},body:data,...options});
const question='Can I use Veyra AI without an API key?';

test('Worker routes and methods match the Node API contract',async()=>{
  const call=path=>worker.fetch(new Request(base+path),settings());
  const health=await call('/health');
  assert.deepEqual(await health.json(),{status:'ok',version:'1'});
  assert.equal(health.headers.get('cache-control'),'no-store');
  assert.equal(health.headers.get('x-content-type-options'),'nosniff');
  const faq=await (await call('/v1/knowledge')).json();
  assert.ok(faq.entries.find(e=>e.question===question));
  assert.ok(faq.entries.every(e=>!Object.hasOwn(e,'terms')));
  for(const e of faq.entries){
    const {matched,question:echo,answer,sources,id}=await (await worker.fetch(post(body(e.question)),settings())).json();
    assert.deepEqual({matched,echo,answer,sources,id},{matched:true,echo:e.question,answer:e.answer,sources:e.sources,id:e.id});
  }
  for(const p of ['/random','/health?token=private','/v1/lookup?'])assert.equal((await call(p)).status,404);
  const method=await call('/v1/lookup');
  assert.equal(method.status,405);assert.equal(method.headers.get('allow'),'POST');
  assert.equal(method.headers.get('access-control-allow-origin'),null);
});
test('Worker rejects private-shaped payloads, malformed JSON and compressed input',async()=>{
  const secret='ghp_abcdefghijklmnopqrstuv';
  for(const data of [body(secret),body('user@example.com needs help'),body('Read chat history'),body('User <@123456789012345678> needs help'),JSON.stringify({question,user:'abc'}),'{bad']){
    const r=await worker.fetch(post(data),settings());
    assert.equal(r.status,400);assert.ok(!(await r.text()).includes(secret));
  }
  const r=await worker.fetch(post(body(question),{headers:{'content-type':'application/json','content-encoding':'gzip'}}),settings());
  assert.equal(r.status,415);
  const noMatch=await worker.fetch(post(body('Unrelated gremlins want pizza')),settings());
  assert.equal((await noMatch.json()).matched,false);
});
test('Worker enforces the byte cap both from Content-Length and on streamed input',async()=>{
  const overflow=await worker.fetch(post(body(question),{headers:{'content-type':'application/json','content-length':'2049'}}),settings());
  assert.equal(overflow.status,413);
  const streamed=await worker.fetch(post(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(2049));controller.close();}}),{duplex:'half'}),settings());
  assert.equal(streamed.status,413);
  const damaged=await worker.fetch(post(Uint8Array.of(255)),settings());
  assert.equal(damaged.status,400);
});
test('Worker has a deadline for slow body reads and cancels that stream',async()=>{
  let cancelled=false;
  const req=post(new ReadableStream({start(controller){controller.enqueue(new Uint8Array([123]));},cancel(){cancelled=true;}}),{duplex:'half'});
  const result=await handleWorkerRequest(req,settings(),{bodyTimeoutMs:20});
  assert.equal(result.status,408);
  assert.equal(cancelled,true);
});
test('Worker fails closed with no binding, denies quota, never trusts X-Real-IP',async()=>{
  const missing=await worker.fetch(post(body(question)),{});
  assert.equal(missing.status,503);
  const keys=[];
  const env={LOOKUP_LOCATION_RATE:{limit:async({key})=>{keys.push(key);return {success:true};}},
    LOOKUP_CLIENT_RATE:{limit:async({key})=>{keys.push(key);return {success:false};}}};
  const limited=await worker.fetch(post(body(question),{headers:{'content-type':'application/json','cf-connecting-ip':'192.0.2.8','x-real-ip':'192.0.2.2'}}),env);
  assert.equal(limited.status,429);
  assert.equal(limited.headers.get('retry-after'),'60');
  assert.deepEqual(keys,['lookup:v1','192.0.2.8']);
});

test('live browser demo returns curated topics only and CORS stays scoped',async()=>{
  const known=['https://veyra-ai.wisp.uno','https://veyra-ai-studio.github.io'];
  for(const origin of known){
    const got=await worker.fetch(new Request(base+'/v1/demo/local-chat',{headers:{Origin:origin}}),settings());
    assert.equal(got.status,200);assert.equal(got.headers.get('access-control-allow-origin'),origin);
    assert.equal(got.headers.get('vary'),'Origin');assert.equal(got.headers.get('access-control-allow-credentials'),null);
    const result=await got.json();
    assert.equal(result.id,'local-chat');assert.equal(result.question,question);assert.equal(result.matched,true);
    assert.ok(result.sources.length);
  }
  for(const origin of ['null','https://lowtidecoder.github.io','https://veyra-ai-studio.github.io.bad.example','https://veyra-ai.wisp.uno.bad.example','https://unrelated.example']){
    const got=await worker.fetch(new Request(base+'/v1/demo/local-chat',{headers:{Origin:origin}}),settings());
    assert.equal(got.status,403);assert.equal(got.headers.get('access-control-allow-origin'),null);
  }
  for(const path of ['/v1/demo/not-a-topic','/v1/demo/local-chat?question=anything','/v1/demo/user@example.com']){
    assert.equal((await worker.fetch(new Request(base+path),settings())).status,404);
  }
  const bogus=await worker.fetch(new Request(base+'/v1/demo/local-chat',{method:'POST'}),settings());
  assert.equal(bogus.status,405);
  const offline=await worker.fetch(new Request(base+'/v1/demo/local-chat',{headers:{Origin:known[0]}}),{});
  assert.equal(offline.status,503);assert.equal(offline.headers.get('access-control-allow-origin'),known[0]);
  const quota=await worker.fetch(new Request(base+'/v1/demo/local-chat'),{...settings(),LOOKUP_CLIENT_RATE:{limit:async()=>({success:false})}});
  assert.equal(quota.status,429);assert.equal(quota.headers.get('retry-after'),'60');
});
