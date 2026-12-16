// Test the actual monthly conditional REST module; never access real data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const {readMonthCasState,putMonthCasState}=await import(pathToFileURL(path.resolve(root,'month-cas.mjs')).href);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html.split('import { readMonthCasState, putMonthCasState, monthSaveMarkers, finishMonthSave, acknowledgeMonthSaveMarkers, saveVerifiedMonthCasState, MONTH_SAVE_UNKNOWN } from "./month-cas.mjs";').length,2);
assert(html.includes('function tkGetMonthCasState(month){return readMonthCasState(month,'));
assert(html.includes('function tkPutMonthCasState(state,nextRaw){return putMonthCasState(state,nextRaw,'));
function setup({offline=false,id='synthetic-id',app='synthetic-app',etag='synthetic-etag',raw='old',getStatus=200,putStatus=200,switchAt='',network=false}={}){
 let uid='A';const trace=[],requests=[];
 const deps={
  tkRequireReadSession(expected){trace.push('guard');if(uid!=='A'||(expected!==undefined&&expected!==uid))throw Error('session changed');return uid},
  isOffline:()=>offline,
  getAuthTok:async()=>{trace.push('id');if(switchAt==='id')uid='B';return id},
  getAppCheckTok:async()=>{trace.push('app');if(switchAt==='app')uid='B';return app},
  monthUrl:(month,token)=>{trace.push('url');assert.equal(month,'2026-12');assert.equal(token,'synthetic-id');return 'https://synthetic.invalid/month'},
  request:async(url,options)=>{requests.push({url,options});assert.equal(url,'https://synthetic.invalid/month');assert.equal(options.cache,'no-store');assert.equal(options.headers['X-Firebase-AppCheck'],'synthetic-app');
   if(options.method==='GET'){trace.push('get');assert.equal(options.headers['X-Firebase-ETag'],'true');return {ok:getStatus===200,status:getStatus,headers:{get:k=>{assert.equal(k,'ETag');return etag}},json:async()=>{trace.push('body');if(switchAt==='body')uid='B';return raw}}}
   assert.equal(options.method,'PUT');trace.push('put');assert.equal(options.headers['if-match'],'synthetic-etag');assert.equal(options.headers['Content-Type'],'application/json');assert.equal(options.body,JSON.stringify('new'));if(switchAt==='put')uid='B';if(network)throw Error('connection lost');return {ok:putStatus===200,status:putStatus};
  }
 };
 return {trace,requests,setUid:v=>{uid=v},read:(month='2026-12')=>readMonthCasState(month,deps),put:(state)=>putMonthCasState(state,'new',deps)};
}
const t=setup();const state=await t.read();
assert.deepEqual(state,{month:'2026-12',raw:'old',etag:'synthetic-etag',url:'https://synthetic.invalid/month',appCheck:'synthetic-app',sessionUid:'A'});
assert.deepEqual(t.trace,['guard','id','url','app','guard','get','body','guard']);
await t.put(state);assert.deepEqual(t.trace.slice(-3),['guard','put','guard']);
assert.equal(t.requests.length,2);
assert.equal((await setup({raw:null}).read()).raw,null);
for(const invalid of ['2026-00','2026-13','2026-1','2026-12-01','invalid','']){const a=setup();await assert.rejects(()=>a.read(invalid),/月の形式/);assert.equal(a.requests.length,0)}
for(const opts of [{offline:true},{id:null},{app:null},{switchAt:'id'},{switchAt:'app'}]){const a=setup(opts);await assert.rejects(()=>a.read());assert.equal(a.requests.length,0)}
for(const opts of [{etag:null},{raw:{}},{raw:1},{raw:[]},{getStatus:403},{switchAt:'body'}]){const a=setup(opts);await assert.rejects(()=>a.read());assert.equal(a.requests.length,1)}
for(const [opts,pattern] of [[{putStatus:412},/別端末/],[{putStatus:403},/HTTP 403/],[{network:true},/connection lost/],[{switchAt:'put'},/session changed/]]){
 const a=setup(opts),s=await a.read();await assert.rejects(()=>a.put(s),pattern);assert.equal(a.requests.length,2,'must not retry PUT');
}
for(const patch of [{appCheck:null},{sessionUid:null},{sessionUid:'B'}]){const a=setup();await assert.rejects(()=>a.put({...state,...patch}));assert.equal(a.requests.length,0)}
const stale=setup();const staleState=await stale.read();stale.setUid('B');await assert.rejects(()=>stale.put(staleState),/session changed/);assert.equal(stale.requests.length,1);
console.log('PASS: monthly REST format, auth, App Check, ETag, conflict and no implicit retries');
