'use strict';
const {isIP}=require('node:net');
const topics={
  'open-ticket':['Open a Cerberus Tickets ticket','How do I open a Cerberus Tickets ticket?'],
  'ticket-privacy':['Cerberus Tickets privacy','Who can see a Cerberus Tickets ticket?'],
  'no-api-key':['Veyra without an API key','Can I use Veyra AI without an API key?'],
  'self-host':['Self-host Veyra','How do I self-host Veyra AI?'],
  'veyra-echo':['Veyra Echo','What is Veyra Echo?'],
  'bug-report':['Report a Veyra bug','Where do I report a bug in Veyra AI?'],
  'music-playback':['Play a song','How do I play a song in Cerberus Music?'],
  'music-queue':['Manage the music queue','How do I manage the queue in Cerberus Music?'],
  'music-lavalink':['Cerberus Music and Lavalink','Does Cerberus Music need Lavalink?'],
};
const SUPPORT_TOPICS=Object.freeze(Object.fromEntries(Object.entries(topics).map(
  ([slug,[label,question]])=>[slug,Object.freeze({label,question})]
)));
const MAX_BODY=16_384;
const DEFAULT_TIMEOUT=3_000;
const SOURCE_URLS=new Set([
  'https://github.com/lowtidecoder/Veyra-AI#choose-where-your-model-runs',
  'https://github.com/lowtidecoder/Veyra-AI#run-with-docker',
  'https://github.com/lowtidecoder/Veyra-AI/issues',
  'https://github.com/lowtidecoder/Veyra-Echo',
  'https://github.com/Cerberus-Bots/Cerberus-Tickets#commands',
  'https://github.com/Cerberus-Bots/Cerberus-Tickets#privacy-and-transcripts',
  'https://github.com/LowTideCoder/Cerberus-Music/tree/main#your-first-listening-session',
  'https://github.com/LowTideCoder/Cerberus-Music/tree/main#-queue-management',
  'https://github.com/LowTideCoder/Cerberus-Music/tree/main#self-hosting',
  'https://github.com/LowTideCoder/Cerberus-Music/tree/main#-supported-platforms',
]);
// Exact legacy aliases only. Keep fixed public help links useful while the
// deployed API and clients are upgraded separately.
const LEGACY_SOURCE_URLS=new Map([
  ['https://cerberustickets.wispbyte.app/#commands','https://github.com/Cerberus-Bots/Cerberus-Tickets#commands'],
  ['https://cerberustickets.wispbyte.app/#privacy','https://github.com/Cerberus-Bots/Cerberus-Tickets#privacy-and-transcripts'],
]);
function normalizeSupportOrigin(origin){
  if(origin==null||(typeof origin==='string'&&!origin.trim()))return null;
  if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+\/?$/i.test(origin.trim()))throw new TypeError('Use an operator-configured HTTPS origin without a path or port.');
  const url=new URL(origin.trim());
  const host=url.hostname;
  if(!host.includes('.')||host.endsWith('.')||isIP(host)||
    !host.split('.').every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x))||
    /\.(?:local|localhost|internal|lan|home|test|invalid|onion|arpa)$/i.test(host))throw new TypeError('Use an operator-configured public DNS name.');
  return url.origin;
}
function safeAnswer(value){
  if(typeof value!=='string')return '';
  return value.normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu,' ')
    .replace(/\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>]+/giu,'[link omitted]')
    .replace(/[@<>`\[\]()*_~|#\\]/gu,' ')
    .replace(/\s+/gu,' ').trim().slice(0,1_100);
}
async function readJson(response){
  const type=response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase();
  const length=response.headers.get('content-length');
  if(type!=='application/json'||(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY))||!response.body)throw new Error('Unexpected FAQ response');
  const reader=response.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let body='', bytes=0, complete=false;
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done){complete=true;break;}
      bytes+=value.byteLength;
      if(bytes>MAX_BODY)throw new Error('FAQ response too large');
      body+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(body+decoder.decode());
  } finally {
    if(!complete)void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
function createSupportClient({origin,timeoutMs=DEFAULT_TIMEOUT,fetch:fetchFn=globalThis.fetch}={}){
  const configured=normalizeSupportOrigin(origin);
  if(!configured)throw new TypeError('A verified public HTTPS origin is required.');
  const endpoint=new URL('/v1/lookup',configured).href;
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>10_000)throw new RangeError('timeoutMs must be an integer between 1 and 10000.');
  if(typeof fetchFn!=='function')throw new TypeError('A fetch implementation is required.');
  return Object.freeze({
    async lookup(topic){
      if(typeof topic!=='string'||!Object.hasOwn(SUPPORT_TOPICS,topic))return null;
      const {question}=SUPPORT_TOPICS[topic];
      const controller=new AbortController();
      let timer;
      const deadline=new Promise(resolve=>{
        timer=setTimeout(()=>{controller.abort();resolve(null);},timeoutMs);
      });
      try {
        return await Promise.race([deadline,(async()=>{
          const response=await fetchFn(endpoint,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},
            body:JSON.stringify({question}),redirect:'error',credentials:'omit',signal:controller.signal});
          if(!response.ok||response.redirected)return null;
          const result=await readJson(response);
          if(result?.version!=='1'||result.matched!==true||result.question!==question||!Array.isArray(result.sources))return null;
          const answer=safeAnswer(result.answer);
          if(!answer)return null;
          const sources=[...new Set(result.sources.slice(0,8).map(source=>source?.url).map(url=>LEGACY_SOURCE_URLS.get(url)??url).filter(url=>SOURCE_URLS.has(url)))].slice(0,3);
          return {answer,sources};
        })()]);
      } catch {return null;}
      finally {clearTimeout(timer);controller.abort();}
    },
  });
}
module.exports=Object.freeze({createSupportClient,normalizeSupportOrigin,SUPPORT_TOPICS});
