// Test actual protected REST helpers without real credentials, network or household data.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const file=process.argv[2]||'index.html';
const html=fs.readFileSync(file,'utf8');
const {writeVerifiedCache,clearRestoredCache}=await import(pathToFileURL(path.resolve(path.dirname(file),'local-cache.mjs')).href);
const {readMonthCasState,putMonthCasState}=await import(pathToFileURL(path.resolve(path.dirname(file),'month-cas.mjs')).href);
const {saveCloudRecord}=await import(pathToFileURL(path.resolve(path.dirname(file),'cloud-save.mjs')).href);
const {readCloudState}=await import(pathToFileURL(path.resolve(path.dirname(file),'cloud-read.mjs')).href);
const {exportBackupSnapshot,prepareRestoreBackup,restoreBackupAtomically}=await import(pathToFileURL(path.resolve(path.dirname(file),'backup-transport.mjs')).href);
const {createAuthSession}=await import(pathToFileURL(path.resolve(path.dirname(file),'auth-session.mjs')).href);
assert.equal(html.split('import { createAuthSession } from "./auth-session.mjs";').length,2);
const {tkRestoreDeepEqual,tkValidateBackupData}=await import(pathToFileURL(path.resolve(path.dirname(file),'backup-integrity.mjs')).href);
function extract(a,b){
 const start=html.indexOf(a),end=html.indexOf(b,start+a.length);
 assert(start>=0&&end>start&&html.indexOf(a,start+1)===-1,'Review REST test anchor: '+a);
 return html.slice(start,end);
}
const session=extract('// Authentication boundary:','function tkWriteBaselineKey(key)');
const cloud=extract('function tkCloudGetState(key){','function Dt(key){');
const month=extract('function tkGetMonthCasState(month){','// Full restoration must be atomic');
const restore=extract('async function tkExportBackupSnapshot(meta={}){','function xde(){');
assert.equal(html.split('import { exportBackupSnapshot, prepareRestoreBackup, restoreBackupAtomically } from "./backup-transport.mjs";').length,2);
const validBackup={schemaVersion:1,'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}), 'tokuhara-month-2026-01-v2':JSON.stringify({variableExpenses:[]})};
const existing={'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}), 'tokuhara-month-2026-01-v2':JSON.stringify({variableExpenses:[{id:'synthetic'}]})};
const {annualRestoreReview}=await import(pathToFileURL(path.resolve(path.dirname(file),'payroll-feature.mjs')).href);
const restoreToken=(await annualRestoreReview(existing,Object.fromEntries(Object.entries(validBackup).filter(([k])=>k!=='schemaVersion')),'A')).token;
const noopToken=(await annualRestoreReview(existing,existing,'A')).token;
function context({appCheck=null,idToken='synthetic-id',kind='cloud',overridePrepare=false,switchAt=null,restoreOutcome=null,storageFailure=false}={}){
 const requests=[],wire=[],trace=[],baselines=new Map([['user:key','old']]),cache=new Map([['fb2_A_key','cached'],['fb_key','legacy'],['theme','dark']]);let saved='old',root={...existing,_write_epoch_v1:7},epoch=7,active={uid:'A'},cacheWrites=0,backups=[];
 const switchUser=()=>{active={uid:'B'};};
 const ctx=vm.createContext({
  restoreToken,noopToken,createAuthSession,exportBackupSnapshot,prepareRestoreBackup,restoreBackupAtomically,writeVerifiedCache,clearRestoredCache,readCloudState,saveCloudRecord,readMonthCasState,putMonthCasState,
  tkRestoreDeepEqual,tkValidateBackupData,
  navigator:{onLine:true},ac:()=>({auth:{currentUser:active}}),clearSensitiveLocalCache:()=>{},
  getAuthTok:async()=>{if(switchAt==='id')switchUser();return idToken;},getAppCheckTok:async()=>{if(switchAt==='app')switchUser();return appCheck;},
  tkCloudPathUrl:(_key,token)=> 'https://synthetic.invalid/households/synthetic/data/key.json?auth='+token,S0:x=>'households/synthetic/data/'+x,pr:x=>x,Yue:{databaseURL:'https://synthetic.invalid'},Xue:'households/synthetic/data',
  tkWriteBaselineKey:()=> 'user:key',tkCloudBaselines:baselines,tokLocalCacheKey:()=> 'fb2_'+active.uid+'_key',
  localStorage:{get length(){return cache.size},key:i=>[...cache.keys()][i]??null,removeItem(k){trace.push('clear:'+k);cache.delete(k)},setItem(){cacheWrites++;}},sessionStorage:{setItem(k,v){trace.push('backup');if(storageFailure)throw Error('synthetic quota exceeded');backups.push([k,JSON.parse(v)]);}},backup:validBackup,
  fetch:async(url,options)=>{
   wire.push({url,options});
   const prefix='https://synthetic.invalid/households/synthetic',query='?auth=synthetic-id';
   assert.equal(options.cache,'no-store');
   assert.equal(options.headers['X-Firebase-AppCheck'],'synthetic-appcheck');
   const method=options.method||'GET';
   if([prefix+'/data/_write_epoch_v1.json'+query,prefix+'/payroll_history_anchor_v1.json'+query].includes(url)){
    assert.equal(method,'GET');assert.equal(options.headers['X-Firebase-ETag'],undefined);
    return {ok:true,json:async()=>url.includes('payroll_history_anchor_v1')?null:epoch};
   }
   requests.push({url,options});trace.push(method==='PATCH'?'PUT':method);
   if(method==='PUT'){
    assert.equal(kind,'restore');assert.equal(url,prefix+'/data.json'+query);assert.equal(options.headers['if-match'],'synthetic-etag');
    if(restoreOutcome==='conflict')return {ok:false,status:412};
    const next=JSON.parse(options.body);assert.equal(next._write_epoch_v1,epoch+1);root=next;epoch=next._write_epoch_v1;
    if(restoreOutcome==='extra')root['tokuhara-extra-v1']='{}';if(restoreOutcome==='network')throw Error('synthetic connection lost');
   }else if(method==='PATCH'){
    assert.notEqual(kind,'restore');assert.equal(url,prefix+'/data.json'+query);assert.equal(options.headers['if-match'],undefined);
    const patch=JSON.parse(options.body),keys=Object.keys(patch).filter(k=>k!=='_write_epoch_v1');assert.equal(keys.length,1);assert(['key','2026-01'].includes(keys[0]));assert.equal(patch._write_epoch_v1,epoch+1);saved=patch[keys[0]];epoch=patch._write_epoch_v1;
   }else{
    assert.equal(method,'GET');assert.equal(options.headers['X-Firebase-ETag'],'true');
    assert(kind==='restore'?url===prefix+'/data.json'+query:[prefix+'/data/key.json'+query,prefix+'/data/2026-01.json'+query].includes(url));
   }
   if(method!=='GET'&&switchAt==='put')switchUser();
   return {ok:true,status:200,headers:{get:key=>key==='ETag'?'synthetic-etag':null},json:async()=>{if(method==='GET'&&switchAt==='get')switchUser();return kind==='restore'?structuredClone(root):saved;}};
  }
 });
 vm.runInContext(session+cloud+month+restore,ctx);
 vm.runInContext('tkObserveAuthSession(ac().auth.currentUser)',ctx);
 if(overridePrepare)vm.runInContext('tkPrepareRestoreBackup=async()=>({current:{data:{_write_epoch_v1:7,"tokuhara-master-v2":"{}"},etag:"synthetic-etag"},target:{"tokuhara-master-v2":"{}",x:"new"},url:"https://synthetic.invalid",appCheck:null})',ctx);
 return {requests,wire,backups,trace,baselines,cache,switchUser,cacheWrites:()=>cacheWrites,run:expr=>vm.runInContext(expr,ctx,{timeout:1000})};
}
const gets=['tkCloudGetState("key")','tkGetMonthCasState("2026-01")','tkPrepareRestoreBackup(backup)'];
for(const expr of gets){
 const c=context();
 await assert.rejects(()=>c.run(expr),/App Check/);
 assert.equal(c.wire.length,0,'Missing App Check must stop before fetch');
 const empty=context({appCheck:''});await assert.rejects(()=>empty.run(expr),/App Check/);assert.equal(empty.wire.length,0);
 const d=context({idToken:null,appCheck:'synthetic-appcheck'});
 await assert.rejects(()=>d.run(expr));assert.equal(d.wire.length,0);
}
for(const expr of ['tkCloudCasSave("key","new")','tkPutMonthCasState({etag:"synthetic-etag",url:"https://synthetic.invalid"},"new")','tkRestoreBackupAtomically(backup,restoreToken)']){
 const c=context({overridePrepare:expr.startsWith('tkRestore')});
 await assert.rejects(()=>c.run(expr),/App Check/);assert.equal(c.wire.length,0);
}
// Verify the separate non-month PUT guard even if a state provider is substituted.
const stale=context();
stale.run('tkCloudGetState=async()=>({raw:"old",etag:"synthetic-etag",url:"https://synthetic.invalid",appCheck:null})');
await assert.rejects(()=>stale.run('tkCloudCasSave("key","new")'),/App Check/);assert.equal(stale.wire.length,0);
const ok={appCheck:'synthetic-appcheck'};
const c=context(ok);await c.run('tkCloudCasSave("key","new")');assert.equal(c.requests.length,3);assert.deepEqual(c.wire.map(r=>r.options.method||'GET'),['GET','GET','GET','PATCH','GET','GET','GET']);
const m=context(ok);await m.run('tkGetMonthCasState("2026-01").then(state=>tkPutMonthCasState(state,"new"))');assert.equal(m.requests.length,2);assert.deepEqual(m.wire.map(r=>r.options.method||'GET'),['GET','GET','GET','PATCH']);
const unreviewed=context({...ok,kind:'restore'});await assert.rejects(()=>unreviewed.run('tkRestoreBackupAtomically(backup)'),/復元テスト/);assert.equal(unreviewed.requests.length,0);
const r=context({...ok,kind:'restore'});await r.run('tkRestoreBackupAtomically(backup,restoreToken)');assert.equal(r.requests.length,3);assert.deepEqual(r.wire.map(r=>r.options.method||'GET'),['GET','GET','GET','PUT','GET','GET','GET']);
assert.deepEqual(r.trace,['GET','backup','PUT','GET','clear:fb_key','clear:fb2_A_key']);
assert.equal(r.baselines.size,0);assert.deepEqual([...r.cache],[['theme','dark']]);
assert.equal(r.backups.length,1);assert.equal(r.backups[0][0],'tokuhara_pre_restore_backup');
assert.deepEqual(JSON.parse(r.requests[1].options.body),{...Object.fromEntries(Object.entries(validBackup).filter(([k])=>k!=='schemaVersion')),_write_epoch_v1:8});
const quota=context({...ok,kind:'restore',storageFailure:true});
await assert.rejects(()=>quota.run('tkRestoreBackupAtomically(backup,restoreToken)'),/quota exceeded/);
assert.deepEqual(quota.trace,['GET','backup']);assert.equal(quota.requests.length,1);assert.equal(quota.wire.length,3);
assert.equal(quota.baselines.size,1);assert.equal(quota.cache.size,3);
// Identical restore must not send a PUT or write a pre-restore backup.
const noop=context({...ok,kind:'restore'});
await noop.run('tkRestoreBackupAtomically('+JSON.stringify({schemaVersion:1,...existing})+',noopToken)');
assert.equal(noop.requests.length,1);assert.equal(noop.wire.length,3);assert.equal(noop.backups.length,0);assert.equal(noop.cacheWrites(),0);
// A UID change while credentials are obtained prevents all three initial REST reads.
for(const expr of gets)for(const switchAt of ['id','app']){
 const t=context({...ok,switchAt});
 await assert.rejects(()=>t.run(expr),/認証状態/);assert.equal(t.wire.length,0);
}
// A UID change while the GET body is being decoded prevents all writes.
for(const [expr,kind] of [['tkCloudCasSave("key","new")','cloud'],['tkGetMonthCasState("2026-01").then(state=>tkPutMonthCasState(state,"new"))','cloud'],['tkRestoreBackupAtomically(backup,restoreToken)','restore']]){
 const t=context({...ok,kind,switchAt:'get'});
 await assert.rejects(()=>t.run(expr),/認証状態/);assert.equal(t.requests.length,1);assert.equal(t.cacheWrites(),0);
}
// An already obtained month state cannot be used after switching users.
const old=context(ok);const oldState=await old.run('tkGetMonthCasState("2026-01")');
old.run('globalThis.oldState='+JSON.stringify(oldState));old.switchUser();
await assert.rejects(()=>old.run('tkPutMonthCasState(oldState,"new")'),/認証状態/);assert.equal(old.requests.length,1);assert.equal(old.wire.length,3);
// An in-flight PUT may have reached the server: reject without another read or cache write.
for(const [expr,kind] of [['tkCloudCasSave("key","new")','cloud'],['tkGetMonthCasState("2026-01").then(state=>tkPutMonthCasState(state,"new"))','cloud'],['tkRestoreBackupAtomically(backup,restoreToken)','restore']]){
 const t=context({...ok,kind,switchAt:'put'});
 await assert.rejects(()=>t.run(expr),/認証状態/);assert.equal(t.requests.length,2);assert.equal(t.cacheWrites(),0);
}
// Restore conflict and ambiguous write outcomes must never initiate an automatic retry.
for(const [restoreOutcome,expectedCount,message] of [['conflict',2,/別端末/],['network',2,/反映済みの可能性/],['extra',3,/読戻し検証/]]){
 const t=context({...ok,kind:'restore',restoreOutcome});
 await assert.rejects(()=>t.run('tkRestoreBackupAtomically(backup,restoreToken)'),message);
 assert.equal(t.requests.length,expectedCount);assert.equal(t.wire.length,expectedCount===3?7:4);assert.equal(t.backups.length,1);
 assert.equal(t.baselines.size,1);assert.equal(t.cache.size,3);assert(!t.trace.some(s=>s.startsWith('clear:')));
 assert.equal(t.backups[0][1]['tokuhara-month-2026-01-v2'],existing['tokuhara-month-2026-01-v2']);
}
console.log('PASS: protected REST auth, session boundaries, normal CAS, restore conflict and ambiguous result handling, full readback verification');
