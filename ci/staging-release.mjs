// Read-only release inventory and byte verification. Never deploys or authenticates.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {publicFiles} from './public-files.mjs';
export const stagingOrigin='https://tokuhara-kakeibo-staging.web.app';
const site='tokuhara-kakeibo-staging';
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
function exact(dir,names){
 assert(fs.lstatSync(dir).isDirectory(),'Expected regular directory: '+dir);
 assert.deepEqual(fs.readdirSync(dir).sort(),[...names].sort(),'Unexpected or missing files: '+dir);
}
function regular(file){
 assert(fs.lstatSync(file).isFile(),'Expected regular file: '+file);
 return fs.readFileSync(file);
}
export function inventory(build,{postDeploy=false}={}){
 const names=['public','firebase.json','.firebaserc'];
 // Firebase CLI creates its local cache outside public. Permit only that regular directory after deploy.
 if(postDeploy&&fs.readdirSync(build).includes('.firebase')){
  assert(fs.lstatSync(path.join(build,'.firebase')).isDirectory(),'Expected regular Firebase CLI cache directory');
  names.push('.firebase');
 }
 exact(build,names);
 exact(path.join(build,'public'),publicFiles);
 const hosting=JSON.parse(regular(path.join(build,'firebase.json')));
 assert.deepEqual(hosting,{hosting:{site,public:'public',ignore:['firebase.json','**/.*','**/node_modules/**'],headers:[{source:'/',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'**/*.html',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'/sw.js',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'**/*.mjs',headers:[{key:'Cache-Control',value:'no-store'}]}]}},'Unexpected Hosting configuration');
 assert.deepEqual(JSON.parse(regular(path.join(build,'.firebaserc'))),{projects:{default:site}},'Wrong Firebase project');
 return Object.fromEntries(publicFiles.map(name=>[name,digest(regular(path.join(build,'public',name)))]));
}
export function createManifest(build,commit,options){
 assert(/^[a-f0-9]{40}$/.test(commit),'Full commit SHA required');
 return {schema:1,commit,origin:stagingOrigin,files:inventory(build,options)};
}
export function verifyLocal(build,manifest,commit,options){
 assert.deepEqual(manifest,createManifest(build,commit,options),'Release manifest or bytes changed');
}
export async function verifyPublished(build,manifest,commit,{download,attempts=5,delay=async()=>{}}){
 verifyLocal(build,manifest,commit,{postDeploy:true});
 assert(Number.isInteger(attempts)&&attempts>=1&&attempts<=5);
 for(const name of publicFiles){
  const expected=manifest.files[name];let matched=false;
  for(let attempt=1;attempt<=attempts;attempt++){
   const url=stagingOrigin+'/'+name+'?verify='+commit+'-'+attempt;
   try{
    const bytes=await download(url);
    if(Buffer.isBuffer(bytes)&&digest(bytes)===expected){matched=true;break;}
   }catch{/* bounded retry for read-only verification */}
   if(attempt<attempts)await delay();
  }
  assert(matched,'Published byte verification failed: '+name);
  console.log('PASS: '+name+' '+expected);
 }
 verifyLocal(build,manifest,commit,{postDeploy:true});
}
