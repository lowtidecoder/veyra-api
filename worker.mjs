import {publicKB,statusError,lookup,validate} from './support-core.mjs';

const BODY_CAP=2048;
const DEADLINE_MS=3000;
const HEADERS={
  'Cache-Control':'no-store',
  'Content-Type':'application/json; charset=utf-8',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin',
};
const send=(status,data,headers)=>new Response(JSON.stringify(data),{status,headers:{...HEADERS,...headers}});
const methodNotAllowed=allow=>send(405,{error:'Method not allowed.'},{Allow:allow});
const DEMO_ORIGINS=new Set(['https://veyra-ai.wisp.uno','https://veyra-ai-studio.github.io']);
const DEMO_TOPICS=new Map(publicKB.entries.map(entry=>[entry.id,entry.question]));

async function demo(request,env,topic){
  const origin=request.headers.get('Origin');
  const headers={Vary:'Origin'};
  if(origin!==null){
    if(!DEMO_ORIGINS.has(origin))return send(403,{error:'This website is not an approved demo origin.'},headers);
    headers['Access-Control-Allow-Origin']=origin;
  }
  if(request.method!=='GET')return send(405,{error:'Method not allowed.'},{...headers,Allow:'GET'});
  const question=DEMO_TOPICS.get(topic);
  if(!question)return send(404,{error:'Unknown demo topic.'},headers);
  try{
    if(!await take(request,env))return send(429,{error:'Lookup limit reached; retry shortly.'},{...headers,'Retry-After':'60'});
    return send(200,lookup(question),headers);
  }catch{
    return send(503,{error:'Lookup temporarily unavailable.'},headers);
  }
}


async function parseBody(request,timeoutMs){
  const type=request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase();
  if(type!=='application/json'||request.headers.has('content-encoding'))throw statusError(415,'Send uncompressed application/json.');
  const length=request.headers.get('content-length');
  if(length!==null&&!/^\d+$/.test(length))throw statusError(400,'Invalid content length.');
  if(length!==null&&Number(length)>BODY_CAP)throw statusError(413,'Request body is too large.');
  if(!request.body)throw statusError(400,'Malformed UTF-8 JSON.');
  const reader=request.body.getReader();
  const buffer=new Uint8Array(BODY_CAP);
  let timer;
  let complete=false;
  const read=async()=>{
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done){complete=true;break;}
      if(size+value.byteLength>BODY_CAP)throw statusError(413,'Request body is too large.');
      buffer.set(value,size);size+=value.byteLength;
    }
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,size)));}
    catch{throw statusError(400,'Malformed UTF-8 JSON.');}
  };
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(statusError(408,'Request body timed out.')),timeoutMs);});
  try{
    return await Promise.race([read(),deadline]);
  }catch(error){
    if(error?.status)throw error;
    throw statusError(400,'Request interrupted.');
  }finally{
    clearTimeout(timer);
    if(!complete)void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
async function take(request,env){
  if(typeof env?.LOOKUP_LOCATION_RATE?.limit!=='function'||typeof env?.LOOKUP_CLIENT_RATE?.limit!=='function')
    throw statusError(503,'Lookup temporarily unavailable.');
  // Cloudflare sets this ingress header. Never trust client-provided forwarding lists.
  // No IP or limiter state is stored or logged by this app.
  const ip=request.headers.get('cf-connecting-ip');
  const key=ip&&/^[0-9a-f:.]{3,45}$/i.test(ip)?ip:'unknown';
  try{
    // Spend the location-wide allowance first to keep per-client limiter work bounded.
    const location=await env.LOOKUP_LOCATION_RATE.limit({key:'lookup:v1'});
    if(!location.success)return false;
    return Boolean((await env.LOOKUP_CLIENT_RATE.limit({key})).success);
  }catch{throw statusError(503,'Lookup temporarily unavailable.');}
}

export async function handleWorkerRequest(request,env,{bodyTimeoutMs=DEADLINE_MS}={}){
  try {
    const url=new URL(request.url);
    // Routes are exact and accept no input in a URL/query string.
    if(url.href.includes('?'))return send(404,{error:'Not found.'});
    const demoMatch=/^\/v1\/demo\/([a-z0-9-]{1,40})$/.exec(url.pathname);
    if(demoMatch)return demo(request,env,demoMatch[1]);
    switch(url.pathname){
      case '/health':
        return request.method==='GET'?send(200,{status:'ok',version:'1'}):methodNotAllowed('GET');
      case '/v1/knowledge':
        return request.method==='GET'?send(200,publicKB):methodNotAllowed('GET');
      case '/v1/lookup': {
        if(request.method!=='POST')return methodNotAllowed('POST');
        if(!await take(request,env))return send(429,{error:'Lookup limit reached; retry shortly.'},{'Retry-After':'60'});
        const data=await parseBody(request,bodyTimeoutMs);
        return send(200,lookup(validate(data)));
      }
      default:return send(404,{error:'Not found.'});
    }
  }catch(error){
    const status=[400,408,413,415,503].includes(error?.status)?error.status:500;
    return send(status,{error:status===500?'Unexpected error.':error.message});
  }
}
export default {fetch:(request,env)=>handleWorkerRequest(request,env)};
