// Test the actual bundled backup export using a synthetic household snapshot.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const file=process.argv[2]||'index.html';
const html=fs.readFileSync(file,'utf8');
const {exportBackupSnapshot,prepareRestoreBackup}=await import(pathToFileURL(path.resolve(path.dirname(file),'backup-transport.mjs')).href);
const {createAuthSession}=await import(pathToFileURL(path.resolve(path.dirname(file),'auth-session.mjs')).href);
assert.equal(html.split('import { createAuthSession } from "./auth-session.mjs";').length,2);
assert.equal(html.split('import { tkRestoreDeepEqual, tkValidateBackupData } from "./backup-integrity.mjs";').length,2);
const {tkRestoreDeepEqual,tkValidateBackupData}=await import(pathToFileURL(path.resolve(path.dirname(file),'backup-integrity.mjs')).href);
function extract(a,b){
 const start=html.indexOf(a),end=html.indexOf(b,start+a.length);
 assert(start>=0&&end>start&&html.indexOf(a,start+1)===-1,'Review backup test anchor: '+a);
 return html.slice(start,end);
}
const session=extract('// Authentication boundary:','function tkWriteBaselineKey(key)');
const source=extract('async function tkExportBackupSnapshot(meta={}){','async function tkRestoreBackupAtomically(backup,annualToken)');
const root={
 'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),
 'tokuhara-month-2025-12-v2':JSON.stringify({variableExpenses:[]}),
 'tokuhara-month-2031-01-v2':JSON.stringify({variableExpenses:[]}),
 'personal_2026-01_tocchan':JSON.stringify({expenses:[]}),
 'tokuhara-asset-master-v1':JSON.stringify({accounts:[]}),
 'tokuhara-asset-2026-01-v1':JSON.stringify({balances:{}}),
 'tokuhara-locked-v1':'[]','tokuhara-events-v1':'[]',
 'tokuhara-addons-advance-donation-v1':JSON.stringify({schema:2,advances:[],donations:[]}),
 'tokuhara-init-v2':'1','tokuhara-future-extension-v1':'{}'
};
function setup({data=root,online=true,id='synthetic-id',app='synthetic-app',etag='synthetic-etag',status=200,switchAt=null,epoch=7,after=epoch,anchors=null}={}){
 let active={uid:'A'};const requests=[];
 const switchUser=()=>{active={uid:'B'};};
 const ctx=vm.createContext({
  createAuthSession,exportBackupSnapshot,prepareRestoreBackup,
  tkRestoreDeepEqual,tkValidateBackupData,
  ac:()=>({auth:{currentUser:active}}),clearSensitiveLocalCache(){},tkCloudBaselines:new Map(),
  navigator:{onLine:online},Xue:'households/synthetic/data',Yue:{databaseURL:'https://synthetic.invalid'},
  getAuthTok:async()=>{if(switchAt==='id')switchUser();return id;},
  getAppCheckTok:async()=>{if(switchAt==='app')switchUser();return app;},
  fetch:async(url,options)=>{
   requests.push({url,options});
   const prefix='https://synthetic.invalid/households/synthetic',query='?auth=synthetic-id';
   if(url===prefix+'/payroll_history_anchor_v1.json'+query||url===prefix+'/data/_write_epoch_v1.json'+query){
    assert.deepEqual(options,{method:'GET',headers:{'X-Firebase-AppCheck':'synthetic-app'},cache:'no-store'});
    return {ok:true,json:async()=>url.includes('payroll_history_anchor_v1')?anchors:after};
   }
   assert.equal(url,prefix+'/data.json'+query);
   assert.equal(options.method||'GET','GET');assert.equal(options.cache,'no-store');
   assert.equal(options.headers['X-Firebase-AppCheck'],'synthetic-app');assert.equal(options.headers['X-Firebase-ETag'],'true');
   return {ok:status===200,status,headers:{get:()=>etag},json:async()=>{if(switchAt==='body')switchUser();return structuredClone(data&&typeof data==='object'&&!Array.isArray(data)&&epoch!==undefined?{...data,_write_epoch_v1:epoch}:data);}};
  }
 });
 vm.runInContext(session+source,ctx);vm.runInContext('tkObserveAuthSession(ac().auth.currentUser)',ctx);
 return {requests,run:expr=>vm.runInContext(expr,ctx,{timeout:1000})};
}
const normal=setup();const backup=await normal.run('tkExportBackupSnapshot()');
assert.equal(normal.requests.length,3);assert.equal(backup.schemaVersion,1);assert.equal(backup._version,2);assert(Number.isFinite(Date.parse(backup._date)));
assert.deepEqual(Object.fromEntries(Object.entries(backup).filter(([k])=>!k.startsWith('_')&&k!=='schemaVersion')),root);
assert.equal(backup._autoBackupBefore,undefined);assert(!Object.hasOwn(backup,'_write_epoch_v1'));
for(const opts of [{epoch:null},{epoch:'7'},{after:8},{anchors:{'unexpected':{generation:1,digest:'a'.repeat(64)}}}]){
 const t=setup(opts);await assert.rejects(()=>t.run('tkExportBackupSnapshot()'));assert(t.requests.length===1||t.requests.length===3);
}
const pre=await normal.run('tkExportBackupSnapshot({_autoBackupBefore:true})');assert.equal(pre._autoBackupBefore,true);
const target=await normal.run('tkPrepareRestoreBackup('+JSON.stringify(backup)+')');
assert.deepEqual(JSON.parse(JSON.stringify(target.target)),{...root,_write_epoch_v1:7});assert.equal(normal.requests.length,9);
for(const options of [{online:false},{id:null},{app:null},{switchAt:'id'},{switchAt:'app'}]){
 const t=setup(options);await assert.rejects(()=>t.run('tkExportBackupSnapshot()'));assert.equal(t.requests.length,0);
}
for(const options of [{etag:null},{status:403},{switchAt:'body'},{data:null},{data:[]},{data:{}},{data:{'tokuhara-master-v2':root['tokuhara-master-v2']}},{data:{...root,'tokuhara-master-v2':'{}'}},{data:{...root,'tokuhara-month-2026-13-v2':'{}'}},{data:{...root,'personal_2026-02_sae':'{}'}},{data:{...root,'tokuhara-future-extension-v1':'bad'}},{data:{...root,'unknown':'{}'}},{data:{...root,'tokuhara-future-extension-v1':{}}}]){
 const t=setup(options);await assert.rejects(()=>t.run('tkExportBackupSnapshot()'));assert.equal(t.requests.length,options.etag===null||options.status===403||options.switchAt==='body'||options.data===null||Array.isArray(options.data)?1:3);
}
// Shared structural validation must reject invalid known records before a restore GET.
for(const [key,value] of [
 ['tokuhara-month-2026-01-v2','{"variableExpenses":[],"fixedOverrides":[]}'],
 ['tokuhara-asset-master-v1','{"accounts":{}}'],
 ['tokuhara-asset-2026-01-v1','{"balances":[]}'],
 ['tokuhara-locked-v1','["2026-13"]'],
 ['tokuhara-events-v1','{}'],
 ['tokuhara-addons-advance-donation-v1','{"schema":1,"advances":[],"donations":[]}'],
 ['tokuhara-invalid/key','{}']
]){
 const bad={...backup,[key]:value};
 const t=setup();await assert.rejects(()=>t.run('tkPrepareRestoreBackup('+JSON.stringify(bad)+')'));assert.equal(t.requests.length,0);
 const e=setup({data:{...root,[key]:value}});await assert.rejects(()=>e.run('tkExportBackupSnapshot()'));assert.equal(e.requests.length,3);
}
const partialFlag=setup();await assert.rejects(()=>partialFlag.run('tkPrepareRestoreBackup('+JSON.stringify({...backup,_addonBackupStatus:'incomplete'})+')'));assert.equal(partialFlag.requests.length,0);
for(const key of ['tokuhara-locked-v1','tokuhara-events-v1','tokuhara-addons-advance-donation-v1','tokuhara-asset-master-v1','personal_2026-01_tocchan']){
 const partial={...backup};delete partial[key];const t=setup();
 await assert.rejects(()=>t.run('tkPrepareRestoreBackup('+JSON.stringify(partial)+')'),/既存データのキー/);assert.equal(t.requests.length,3);
}
// Unrecognized extension absent in an older file is preserved, not deleted.
const legacy={...backup};delete legacy['tokuhara-future-extension-v1'];
const older=setup();const preserved=await older.run('tkPrepareRestoreBackup('+JSON.stringify(legacy)+')');
assert.equal(preserved.target['tokuhara-future-extension-v1'],root['tokuhara-future-extension-v1']);
assert(html.includes('const k=async m=>tkExportBackupSnapshot(m),g=async()=>{'));
console.log('PASS: authenticated root read with index and epoch verification, all stored months/extensions retained, backup round trip, incomplete/malformed/auth-changing reads rejected');

for(const probe of [true,123,"ping",{timestamp:1}]){
 const past='personal_2025-10_tocchan';
 const data={...root,[past]:JSON.stringify({expenses:[]}),_diagnostic_ping_v1:probe};
 const sim=setup({data});
 const file=await sim.run('tkExportBackupSnapshot()');
 assert.equal(file[past],data[past]);
 assert(!Object.hasOwn(file,'_diagnostic_ping_v1'));
 const plan=await sim.run('tkPrepareRestoreBackup('+JSON.stringify({...file,_diagnostic_ping_v1:"tamper"})+')');
 assert.deepEqual(plan.target,{...data,_write_epoch_v1:7});
 delete file[past];
 await assert.rejects(()=>sim.run('tkPrepareRestoreBackup('+JSON.stringify(file)+')'),/既存データのキー/);
 for(const bad of [{_diagnostic_ping_v2:true},{[past]:'invalid'}]){
  await assert.rejects(()=>setup({data:{...data,...bad}}).run('tkExportBackupSnapshot()'));
 }
}
console.log('PASS: keep historical rows and live diagnostic state, reject missing or invalid data');
