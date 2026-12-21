import http from 'node:http';
import fs from 'node:fs';
import {isIP} from 'node:net';
import {pathToFileURL} from 'node:url';
const kb=JSON.parse(fs.readFileSync(new URL('./knowledge.v1.json',import.meta.url),'utf8'));
const publicEntry=({id,question,answer,sources})=>({id,question,answer,sources});
const publicKB={version:kb.version,entries:kb.entries.map(publicEntry)};
const fallback={title:'Veyra AI project documentation',url:'https://github.com/lowtidecoder/Veyra-AI'};
const cap=350;
const statusError=(status,message)=>Object.assign(new Error(message),{status});
const stop=new Set(['the','a','an','in','to','on','of','and','for','can','how','do','i','my','is','with','and','please','veyra','ai']);
const words=s=>s.normalize('NFKC').toLowerCase().replace(/[’']/g,'').match(/[a-z0-9]+/g)||[];
function lookup(question) {
  const q=words(question), phrase=' '+q.join(' ')+' ', query=new Set(q.filter(t=>!stop.has(t)));
  const ranked=kb.entries.map(entry=>{
    const best=Math.max(0,...entry.terms.map(term=>phrase.includes(' '+term+' ')?(term.includes(' ')?5:2):0));
    const known=new Set(words(entry.terms.join(' ')+' '+entry.question).filter(t=>!stop.has(t)));
    const hits=[...query].filter(t=>known.has(t)).length;
    return {entry,best,score:best+hits};
  }).filter(row=>row.best>=5||row.score>=3).sort((a,b)=>b.score-a.score||a.entry.id.localeCompare(b.entry.id));
  if (!ranked.length||ranked[0].score===ranked[1]?.score) {
    return {version:kb.version,matched:false,answer:'No matching entry in the public support guide. Check the project documentation or ask a short, general product question.',sources:[fallback]};
  }
  return {version:kb.version,matched:true,...publicEntry(ranked[0].entry)};
}

function validate(payload) {
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length!==1||typeof payload.question!=='string')throw statusError(400,'Send a JSON object containing only question.');
  const s=payload.question.normalize('NFKC').trim();
  if(s.length<4||s.length>cap||/[\r\n\u0000-\u001f\u007f]/u.test(payload.question))throw statusError(400,'Ask one plain-text support question of 4–350 characters on one line.');
  // Screening is conservative, not a redaction guarantee. Clients must not send private content.
  if(/\d{17,20}|<[@#][!&]?\d+>|(?:discord(?:app)?\.com|discord\.gg)\s*\/|\b(?:transcript|conversation history|chat history|ticket history)\b|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b(?:sk|rk|ghp|gho)[-_][A-Z0-9_-]{12,}/iu.test(s))
    throw statusError(400,'Send a public product question without Discord IDs, links, transcripts, contact details or credentials.');
  return s;
}
async function read(req) {
  const media=req.headers['content-type']?.split(';',1)[0].toLowerCase().trim();
  if(media!=='application/json'||req.headers['content-encoding'])throw statusError(415,'Send uncompressed application/json.');
  const max=2048;
  if(Number(req.headers['content-length']||0)>max)throw statusError(413,'Request body is too large.');
  const raw=await new Promise((resolve,reject)=>{
    const chunks=[];let bytes=0,ignored=false;
    req.on('data',c=>{
      if(ignored)return;
      bytes+=c.length;
      if(bytes>max){ignored=true;reject(statusError(413,'Request body is too large.'));return;}
      chunks.push(c);
    });
    req.on('end',()=>{if(!ignored)resolve(Buffer.concat(chunks));});
    req.on('error',reject);
    req.on('aborted',()=>reject(statusError(400,'Request interrupted.')));
  });
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}
  catch{throw statusError(400,'Malformed UTF-8 JSON.');}
}
function int(env,key,fallback,max) {
  const raw=env[key]??String(fallback);
  if(!/^\d+$/.test(raw))throw Error(key+' must be a positive integer.');
  const n=Number(raw);
  if(n<1||n>max)throw Error(key+' is out of range.');
  return n;
}
export function config(env) {
  const trust=env.TRUST_PROXY_REAL_IP??'false';
  if(!['true','false'].includes(trust))throw Error('TRUST_PROXY_REAL_IP must be true or false.');
  return {host:env.HOST||'127.0.0.1',port:int(env,'PORT',8080,65535),perClient:int(env,'LOOKUP_PER_MINUTE',20,1000),global:int(env,'LOOKUP_GLOBAL_PER_MINUTE',300,10000),trustProxy:trust==='true'};
}
export function createSupportServer(settings,now=Date.now) {
  let minute=0,total=0;
  const clients=new Map();
  function take(req,res){
    const tick=Math.floor(now()/60000);
    if(tick!==minute){minute=tick;total=0;clients.clear();}
    const forwarded=settings.trustProxy?req.headers['x-real-ip']:null;
    const key=typeof forwarded==='string'&&isIP(forwarded)?forwarded:req.socket.remoteAddress||'unknown';
    if(total>=settings.global||(clients.get(key)||0)>=settings.perClient){
      res.setHeader('Retry-After',Math.max(1,60-Math.floor(now()/1000)%60));
      throw statusError(429,'Lookup limit reached; retry shortly.');
    }
    total++;clients.set(key,(clients.get(key)||0)+1);
  }
  const handler=async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    const send=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data));};
    try{
      const route=req.url;
      if(route==='/health') {
        if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{error:'Method not allowed.'});}
        return send(200,{status:'ok',version:'1'});
      }
      if(route==='/v1/knowledge') {
        if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{error:'Method not allowed.'});}
        return send(200,publicKB);
      }
      if(route==='/v1/lookup') {
        if(req.method!=='POST'){res.setHeader('Allow','POST');return send(405,{error:'Method not allowed.'});}
        take(req,res);
        const payload=await read(req);
        return send(200,lookup(validate(payload)));
      }
      return send(404,{error:'Not found.'});
    }catch(e) {
      if(res.destroyed)return;
      const status=e.status||500;
      if(status===413)res.setHeader('Connection','close');
      return send(status,{error:status===500?'Unexpected error.':e.message});
    }
  };
  const server=http.createServer({maxHeaderSize:8192},handler);
  server.requestTimeout=8000;server.headersTimeout=4000;server.keepAliveTimeout=3000;
  server.maxRequestsPerSocket=120;
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const settings=config(process.env);
  const server=createSupportServer(settings);
  server.on('error',e=>{console.error('Support API listener failed:',e.code||e.name);process.exitCode=1;});
  server.listen(settings.port,settings.host,()=>console.log('Veyra Public Support API v1 listening.'));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close());
}
