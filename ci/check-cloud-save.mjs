// Exercise the shipped non-month CAS save with synthetic dependencies only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const {saveCloudRecord}=await import(pathToFileURL(path.resolve(root,'cloud-save.mjs')).href);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html.split('import { saveCloudRecord, saveCurrentMonthClose } from "./cloud-save.mjs";').length,2);
assert(html.includes('function tkCloudCasSave(key,value,options){return saveCloudRecord(key,value,options,'));
function setup({hasBaseline=true,baseline='old',raw='old',app='synthetic-app',stateUid='A',identity='A:key',status=200,network=false,readFail=false,readbackFail=false,readback='new',switchAt=null,epoch=7}={}){
 let uid='A',reads=0;const trace=[],requests=[],writes=[],baselines=new Map(hasBaseline?[[identity,baseline]]:[]);
 const deps={
  tkRequireReadSession(expected){trace.push('guard');if(uid!=='A'||(expected!==undefined&&expected!==uid))throw Error('session changed');return uid},
  tkWriteBaselineKey(key){assert.equal(key,'key');return identity},
  tkCloudBaselines:baselines,
  tkCloudGetState:async key=>{assert.equal(key,'key');reads++;trace.push('read'+reads);if((reads===1&&readFail)||(reads===2&&readbackFail))throw Error('read failed');if(switchAt==='read'+reads)uid='B';return {raw:reads===1?raw:readback,etag:'synthetic-etag',url:'https://synthetic.invalid/households/synthetic/data/key.json',appCheck:app,sessionUid:stateUid,epoch}},
  request:async(url,options)=>{trace.push('put');requests.push({url,options});assert.equal(url,'https://synthetic.invalid/households/synthetic/data.json');assert.deepEqual(options,{method:'PATCH',headers:{'Content-Type':'application/json','X-Firebase-AppCheck':'synthetic-app'},body:JSON.stringify({key:'new',_write_epoch_v1:8}),cache:'no-store'});if(switchAt==='put')uid='B';if(network)throw Error('connection lost');return {ok:status===200,status}},
  tokLocalCacheKey:key=>'fb2_A_'+key,
  writeCache:(...args)=>{trace.push('cache');assert.equal(baselines.get(identity),'new');writes.push(args)}
 };
 return {trace,requests,writes,baselines,reads:()=>reads,run:(options,value='new')=>saveCloudRecord('key',value,options,deps)};
}
for(const opts of [{},{hasBaseline:false,raw:null},{baseline:null,raw:null}]){
 const t=setup(opts);assert.deepEqual(await t.run(),{key:'key',value:'new',fbOk:true});
 assert.deepEqual(t.trace,['guard','read1','guard','guard','put','guard','read2','guard','cache']);
 assert.equal(t.baselines.get('A:key'),'new');assert.deepEqual(t.writes,[['fb2_A_key','key','new']]);
}
const metadata=setup({hasBaseline:false});await metadata.run({allowUnloaded:true});assert.equal(metadata.requests.length,1);
const loadedMetadata=setup({raw:'changed'});await assert.rejects(()=>loadedMetadata.run({allowUnloaded:true}),/別端末/);assert.equal(loadedMetadata.requests.length,0);
for(const [opts,message,reads,puts] of [
 [{identity:null},/ログイン/,0,0],
 [{hasBaseline:false},/編集前/,1,0],
 [{raw:'changed'},/別端末/,1,0],
 [{app:null},/App Check/,1,0],
 [{stateUid:'B'},/認証状態/,1,0],
 [{readFail:true},/read failed/,1,0],
 [{switchAt:'read1'},/session changed/,1,0],
 [{status:412},/競合/,1,1],
 [{status:403},/HTTP 403/,1,1],
 [{network:true},/反映済みの可能性/,1,1],
 [{switchAt:'put'},/session changed/,1,1],
 [{readbackFail:true},/read failed/,2,1],
 [{readback:'changed'},/保存後の検証/,2,1],
 [{switchAt:'read2'},/session changed/,2,1]
]){
 const t=setup(opts);const before=[...t.baselines];
 await assert.rejects(()=>t.run(),message);
 assert.equal(t.reads(),reads);assert.equal(t.requests.length,puts);
 assert.deepEqual([...t.baselines],before);assert.equal(t.writes.length,0);
}
const stale=setup();await assert.rejects(()=>stale.run({expectedEpoch:6}),/月締め確認後/);assert.equal(stale.requests.length,0);
const fresh=setup();await fresh.run({expectedEpoch:7});assert.equal(fresh.requests.length,1);
const uninitialized=setup({epoch:null});await assert.rejects(()=>uninitialized.run());assert.equal(uninitialized.requests.length,0);assert.equal(uninitialized.writes.length,0);
const bad=setup();await assert.rejects(()=>bad.run(undefined,123),/型が不正/);assert.equal(bad.reads(),0);
const a=html.indexOf('async function fr(key,value,{expectedEpoch}={}){'),b=html.indexOf('function Ka()',a);assert(a>=0&&b>a);
const seen=[],warnings=[];let failure=false;
const ctx=vm.createContext({tkCloudCasSave:async(key,value,options)=>{seen.push([key,options.allowUnloaded]);if(failure)throw Error('synthetic failure');return {key,value}},console:{error(){}},Yr:(...args)=>warnings.push(args)});
vm.runInContext(html.slice(a,b),ctx);
for(const key of ['tokuhara-last-update-v1','tokuhara-init-v2','tokuhara-master-v2','personal_2026-12_tocchan','tokuhara-last-update-v1-extra'])await ctx.fr(key,'new');
assert.deepEqual(seen,[['tokuhara-last-update-v1',true],['tokuhara-init-v2',true],['tokuhara-master-v2',false],['personal_2026-12_tocchan',false],['tokuhara-last-update-v1-extra',false]]);
failure=true;await assert.rejects(()=>ctx.fr('tokuhara-master-v2','new'),/synthetic failure/);assert.equal(warnings.length,1);assert.equal(seen.length,6);
console.log('PASS: guarded cloud PATCH generation and baseline guards, readback, metadata exceptions, no retries or cache mutation on failure');
