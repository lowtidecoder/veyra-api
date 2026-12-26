import http from 'node:http';
import {isIP} from 'node:net';
import {pathToFileURL} from 'node:url';
import {publicKB,statusError,lookup,validate} from './support-core.mjs';
const BODY_DEADLINE_MS=3000;
async function read(req,timeoutMs) {
  const media=req.headers['content-type']?.split(';',1)[0].toLowerCase().trim();
  if(media!=='application/json'||Object.hasOwn(req.headers,'content-encoding'))throw statusError(415,'Send uncompressed application/json.');
  const max=2048;
  if(Number(req.headers['content-length']||0)>max)throw statusError(413,'Request body is too large.');
  const raw=await new Promise((resolve,reject)=>{
    const chunks=[];let bytes=0,done=false;
    const finish=(error)=>{
      if(done)return;
      done=true;clearTimeout(timer);
      if(error){chunks.length=0;reject(error);}
      else resolve(Buffer.concat(chunks));
    };
    // Bound the entire body read independently of Node's periodic transport
    // timeout. The handler closes timed-out connections after sending 408.
    const timer=setTimeout(()=>finish(statusError(408,'Request body timed out.')),timeoutMs);
    req.on('data',c=>{
      if(done)return;
      bytes+=c.length;
      if(bytes>max){finish(statusError(413,'Request body is too large.'));return;}
      chunks.push(c);
    });
    req.on('end',()=>finish());
    req.on('error',()=>finish(statusError(400,'Request interrupted.')));
    req.on('aborted',()=>finish(statusError(400,'Request interrupted.')));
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
export function createSupportServer(settings,now=Date.now,{bodyTimeoutMs=BODY_DEADLINE_MS}={}) {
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
        const payload=await read(req,bodyTimeoutMs);
        return send(200,lookup(validate(payload)));
      }
      return send(404,{error:'Not found.'});
    }catch(e) {
      if(res.destroyed)return;
      const status=e.status||500;
      if(status===408||status===413)res.setHeader('Connection','close');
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
