import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import http from 'node:http';
import {createSupportServer,config} from '../server.mjs';
async function fixture(t,opts={},options={}){
  let clock=60_000;
  const s=createSupportServer({perClient:20,global:300,trustProxy:false,...opts},()=>clock,options);
  s.listen(0,'127.0.0.1');await once(s,'listening');
  t.after(()=>{s.closeAllConnections();s.close();});
  const url='http://127.0.0.1:'+s.address().port;
  const post=(body,headers={})=>fetch(url+'/v1/lookup',{method:'POST',body:typeof body==='string'?body:JSON.stringify(body),headers:{'Content-Type':'application/json',...headers}});
  return {url,post,advance:()=>{clock+=60_000;}};
}
test('public endpoints expose sourced, versioned FAQ and no routing knobs',async t=>{
  const f=await fixture(t);
  const health=await fetch(f.url+'/health');
  assert.equal(health.status,200);
  assert.deepEqual(await health.json(),{status:'ok',version:'1'});
  const r=await fetch(f.url+'/v1/knowledge');
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(r.headers.get('access-control-allow-origin'),null);
  const body=await r.json();
  assert.equal(body.version,'1');assert.ok(body.entries.length>=4);
  assert.ok(body.entries.every(item=>!item.terms && item.sources.every(src=>new URL(src.url).protocol==='https:')));
});
test('Tickets public help sources point to reachable canonical repository sections',async t=>{
  const f=await fixture(t);
  const expected={
    'cerberus-open':'https://github.com/Cerberus-Bots/Cerberus-Tickets#commands',
    'cerberus-privacy':'https://github.com/Cerberus-Bots/Cerberus-Tickets#privacy-and-transcripts',
  };
  const knowledge=await (await fetch(f.url+'/v1/knowledge')).json();
  for(const [id,url] of Object.entries(expected)){
    const entry=knowledge.entries.find(e=>e.id===id);
    assert.equal(entry.sources[0].url,url);
    const lookup=await (await f.post({question:entry.question})).json();
    assert.equal(lookup.sources[0].url,url);
  }
});
test('lookup is deterministic and returns only curated answers and sources',async t=>{
  const f=await fixture(t);
  const q={question:'How can I self-host using Docker?'};
  const a=await (await f.post(q)).json(), b=await (await f.post(q)).json();
  assert.equal(a.matched,true);assert.equal(a.id,'self-host');
  assert.deepEqual(a,b);assert.ok(!JSON.stringify(a).includes(q.question));
  const missing=await(await f.post({question:'What should I plant on Neptune?'})).json();
  assert.equal(missing.matched,false);assert.equal(missing.sources.length,1);
});
test('private-shaped input, unexpected fields, invalid encodings and oversized requests are rejected',async t=>{
  const f=await fixture(t);
  for(const input of [{question:'How do I install?',guildId:'1550497930194454859'},
    {question:'My ticket id is 1550497930194454859.'},{question:'Here is ticket history'},
    {question:'Do you need my email user@example.invalid?'},{question:'Chapter One\nChapter Two'},
    {question:'Join discord.gg/example'},{question:'x'.repeat(351)}]){
    const r=await f.post(input);assert.equal(r.status,400,JSON.stringify(input));
    assert.ok(!(await r.text()).includes('1550497930194454859'));
  }
  assert.equal((await f.post('{ broken')).status,400);
  assert.equal((await f.post('x'.repeat(2050))).status,413);
  assert.equal((await f.post({question:'About Echo'},{'Content-Type':'text/plain'})).status,415);
  assert.equal((await f.post({question:'About Echo'},{'Content-Encoding':''})).status,415);
  assert.equal((await fetch(f.url+'/v1/lookup')).status,405);
});
test('per-IP/global quota resets; untrusted forwarding does not create per-IP buckets',async t=>{
  const f=await fixture(t,{perClient:1,global:1});
  const body={question:'Does Veyra support Docker?'};
  assert.equal((await f.post(body,{'X-Real-IP':'203.0.113.1'})).status,200);
  const blocked=await f.post(body,{'X-Real-IP':'203.0.113.2'});
  assert.equal(blocked.status,429);assert.equal(blocked.headers.get('retry-after'),'60');
  f.advance();
  assert.equal((await f.post(body)).status,200);
});
test('process configuration defaults private bind and rejects unbounded limits',()=>{
  assert.deepEqual(config({}),{host:'127.0.0.1',port:8080,perClient:20,global:300,trustProxy:false});
  assert.throws(()=>config({LOOKUP_GLOBAL_PER_MINUTE:'0'}),/out of range/);
  assert.throws(()=>config({PORT:'bad'}),/positive integer/);
  assert.throws(()=>config({TRUST_PROXY_REAL_IP:'yes'}),/true or false/);
});

test('Node API closes a stalled request body at its read deadline and remains healthy',async t=>{
  const f=await fixture(t,{}, {bodyTimeoutMs:50});
  const response=await new Promise((resolve,reject)=>{
    let result,closed=false;
    const finish=()=>{if(result&&closed){clearTimeout(timer);resolve(result);}};
    const req=http.request(f.url+'/v1/lookup',{
      method:'POST',
      headers:{'Content-Type':'application/json','Content-Length':'100'},
    },res=>{
      let body='';
      res.setEncoding('utf8');
      res.on('data',value=>body+=value);
      res.on('end',()=>{
        try {
          result={status:res.statusCode,connection:res.headers.connection,body:JSON.parse(body)};
          finish();
        }catch(error){clearTimeout(timer);reject(error);}
      });
      res.on('error',reject);
    });
    const timer=setTimeout(()=>req.destroy(Error('No bounded response and socket closure for partial POST')),2000);
    req.on('error',error=>{clearTimeout(timer);reject(error);});
    req.on('socket',socket=>socket.once('close',()=>{closed=true;finish();}));
    req.write('{"question":"');
    // Do not end the request: the sender stalls before its declared body length.
  });
  assert.deepEqual(response,{
    status:408,connection:'close',body:{error:'Request body timed out.'},
  });
  assert.equal((await fetch(f.url+'/health')).status,200);
  assert.equal((await f.post({question:'Can I use Veyra AI without an API key?'})).status,200);
});
