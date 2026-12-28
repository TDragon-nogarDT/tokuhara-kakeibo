// Read-only monitor: reviewed public static files only, no credentials, DB or OneDrive.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {publicFiles} from './public-files.mjs';
const ORIGIN='https://tdragon-nogardt.github.io/tokuhara-kakeibo/';
const MAX=8_000_000;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function publicManifest(root){
 if(publicFiles.length!==24||new Set(publicFiles).size!==24)throw Error('Public allowlist changed; review monitor');
 const result=Object.fromEntries(publicFiles.map(name=>{
  const buf=fs.readFileSync(path.join(root,name));
  if(buf.length===0||buf.length>MAX)throw Error('Invalid expected file: '+name);
  return [name,{hash:digest(buf),size:buf.length}];
 }));
 return {...result,'':result['index.html']};
}
async function inspect(name,expected,{fetchImpl,signalFor,stamp}){
 const url=ORIGIN+name+'?quality-monitor='+stamp;
 try{
  const response=await fetchImpl(url,{method:'GET',redirect:'manual',cache:'no-store',headers:{'Accept-Encoding':'identity','Cache-Control':'no-cache'},signal:signalFor()});
  if(response.status!==200||response.redirected||response.url&&!response.url.startsWith(ORIGIN)){await response.body?.cancel();return 'HTTP_OR_REDIRECT';}
  const contentLength=response.headers.get('content-length');
  if(contentLength!==null&&Number(contentLength)>MAX){await response.body?.cancel();return 'SIZE';}
  if(!response.body)return 'NO_BODY';
  const reader=response.body.getReader(),sum=createHash('sha256');let size=0;
  try{
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX||size>expected.size){await reader.cancel();return 'SIZE';}sum.update(value);}
  }finally{reader.releaseLock();}
  if(size!==expected.size)return 'SIZE';
  return sum.digest('hex')===expected.hash?'MATCH':'HASH';
 }catch{return 'UNAVAILABLE';}
}
export async function monitorPublicRelease(root,{fetchImpl=fetch,signalFor=()=>AbortSignal.timeout(25000),wait=ms=>new Promise(r=>setTimeout(r,ms)),stamp=()=>Date.now(),attempts=3,log=console.log}={}){
 if(!Number.isInteger(attempts)||attempts<1||attempts>3)throw Error('Invalid retry limit');
 const manifest=publicManifest(root),targets=Object.entries(manifest);
 let results={};
 for(let attempt=1;attempt<=attempts;attempt++){
  // Recheck all files in each attempt. Do not combine files from different releases.
  results={};
  for(let i=0;i<targets.length;i+=4){
   const batch=targets.slice(i,i+4);
   await Promise.all(batch.map(async([name,expected])=>{results[name]=await inspect(name,expected,{fetchImpl,signalFor,stamp:stamp()});}));
  }
  const failed=Object.entries(results).filter(([,status])=>status!=='MATCH');
  if(!failed.length){log('PASS public root and all 24 allowlisted files match reviewed source');return {ok:true,results,attempt};}
  log('Attempt '+attempt+': '+failed.map(([name,status])=>(name||'(root)')+':'+status).join(', '));
  if(attempt<attempts)await wait(15000);
 }
 return {ok:false,results,attempt:attempts};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2]||'.';
 const result=await monitorPublicRelease(root);
 if(!result.ok)process.exitCode=1;
}
