import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createSupportClient,normalizeSupportOrigin,SUPPORT_TOPICS} from '@lowtidecoder/veyra-support';
const common=createRequire(import.meta.url)('@lowtidecoder/veyra-support');
const origin='https://support.veyra.example';
const url=origin+'/v1/lookup';
const sample='open-ticket';
const allowed='https://github.com/Cerberus-Bots/Cerberus-Tickets#commands';
const body=(extra={})=>({version:'1',matched:true,question:SUPPORT_TOPICS[sample].question,answer:'Open the public support panel.',sources:[{url:allowed}],...extra});
test('named imports and CJS require expose the same implementation and frozen topics',()=>{
  assert.equal(common.createSupportClient,createSupportClient);
  assert.equal(common.SUPPORT_TOPICS,SUPPORT_TOPICS);
  assert.equal(common.normalizeSupportOrigin,normalizeSupportOrigin);
  assert.equal(Object.keys(SUPPORT_TOPICS).length,9);
  assert.ok(Object.isFrozen(SUPPORT_TOPICS)&&Object.isFrozen(SUPPORT_TOPICS[sample]));
});
test('transport sends only the selected public question and never follows redirects',async()=>{
  let calls=0;
  const client=createSupportClient({origin,fetch:async(target,options)=>{
    calls++;
    assert.equal(target,url);
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.deepEqual(Object.keys(options.headers),['Accept','Content-Type']);
    const request=JSON.parse(options.body);
    assert.deepEqual(Object.keys(request),['question']);
    assert.ok(Object.values(SUPPORT_TOPICS).some(({question})=>question===request.question));
    return Response.json(body({question:request.question}));
  }});
  for(const topic of Object.keys(SUPPORT_TOPICS))assert.deepEqual(await client.lookup(topic),{answer:'Open the public support panel.',sources:[allowed]});
  for(const topic of ['not a command','__proto__','constructor','Hello!'])assert.equal(await client.lookup(topic),null);
  assert.equal(calls,9);
});
test('operator configuration requires a DNS-only, HTTPS origin',()=>{
  assert.equal(normalizeSupportOrigin(' '),null);
  assert.equal(normalizeSupportOrigin(origin+'/'),origin);
  for(const bad of [undefined,'','http://abc.example','https://127.0.0.1','https://[::1]','https://intranet','https://x.local',
    'https://example.com:443','https://example.com/path','https://example.com/?','https://user:pass@example.com'])
    assert.throws(()=>createSupportClient({origin:bad}),TypeError);
  assert.throws(()=>createSupportClient({origin,timeoutMs:1e5}),RangeError);
});
test('only verified docs survive and plain text cannot contain a mention or arbitrary protocol URL',async()=>{
  const client=createSupportClient({origin,fetch:async()=>Response.json(body({answer:'<@123> @everyone [x](https://example.com) safe',
    sources:[{url:'https://example.com'},{url:allowed},{url:allowed}]}))});
  assert.deepEqual(await client.lookup(sample),{answer:'123 everyone x link omitted safe',sources:[allowed]});
});
test('Tickets sources normalize exact legacy URLs to canonical repository anchors',async()=>{
  const command='https://github.com/Cerberus-Bots/Cerberus-Tickets#commands';
  const privacy='https://github.com/Cerberus-Bots/Cerberus-Tickets#privacy-and-transcripts';
  const client=createSupportClient({origin,fetch:async()=>Response.json(body({sources:[
    {url:'https://cerberustickets.wispbyte.app/#commands'},{url:command},{url:'https://cerberustickets.wispbyte.app/#privacy'},{url:privacy},
    {url:command+'-lookalike'},{url:'https://github.com.evil.example/Cerberus-Bots/Cerberus-Tickets#commands'},
    {url:'https://cerberustickets.wispbyte.app/?redirect=evil#commands'}
  ]}))});
  assert.deepEqual((await client.lookup(sample)).sources,[command,privacy]);
});
test('malformed, oversized, redirected, rate limited, and mismatched responses fail closed',async()=>{
  for(const factory of [
    ()=>Response.json(body({matched:false})),()=>Response.json(body({question:'different'})),
    ()=>Response.json(body({version:'2'})),()=>Response.json(body({answer:'x'.repeat(20_000)})),
    ()=>new Response('',{status:429}),()=>new Response('',{status:302,headers:{Location:'https://untrusted.example'}}),
    ()=>new Response('{broken',{headers:{'Content-Type':'application/json'}}),
    ()=>new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':'100000'}}),
    ()=>{throw new Error('network failure');},
  ])assert.equal(await createSupportClient({origin,fetch:factory}).lookup(sample),null);
});
test('overall fetch/body timeout aborts in-flight work',async()=>{
  let signal;
  const client=createSupportClient({origin,timeoutMs:25,fetch:async(_,options)=>{
    signal=options.signal;
    return new Response(new ReadableStream({start(controller){
      controller.enqueue(new TextEncoder().encode('{'));
      signal.addEventListener('abort',()=>controller.error(new Error('cancelled')),{once:true});
    }}),{headers:{'Content-Type':'application/json'}});
  }});
  assert.equal(await client.lookup(sample),null);
  assert.equal(signal.aborted,true);
});
