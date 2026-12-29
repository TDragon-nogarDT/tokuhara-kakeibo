import assert from 'node:assert/strict';
import {createOneSyncController,summarizeBackupHistory} from '../onesync-controller.mjs';
import {createRecoveryMaterial,downloadBackupName,backupFileId,dispatchBackupDownload,FOLDER_NAME} from '../onesync-crypto.mjs';
import {downloadRetryState,DOWNLOAD_RETRY_DELAY} from '../onesync-store.mjs';
import {backupFailureText,backupHealthMessage,createOneSyncRuntime} from '../onesync-panel.mjs';
const {key,recoveryCode}=await createRecoveryMaterial();
let scope='staging:fixture',time=Date.parse('2026-12-21T03:00:00Z'),active=true,permissionCalls=0,dispatches=[],fail=false,oversize=false,changing=false,readFail=false;
const handle={kind:'directory',name:FOLDER_NAME,queryPermission:async()=>{permissionCalls++;return 'denied'}};
let setup={key,handle,enabled:true};const jobs=new Map();
const snapshot=()=>({schemaVersion:1,_version:2,_date:new Date(time).toISOString(),'tokuhara-master-v2':'{"fixedExpenses":[],"subscriptions":[],"savings":[]}','tokuhara-month-2026-12-v2':JSON.stringify({variableExpenses:[{name:oversize?'x'.repeat(7_600_000):'synthetic'}]})});
const latest=()=>[...jobs].reverse().find(([,j])=>j.method==='download'&&['download-requested','download-verified'].includes(j.status));
const store={getSetup:async()=>({...setup}),getJob:async slot=>jobs.get(slot),getLastVerified:async()=>[...jobs].reverse().find(([,j])=>['download-verified','local-verified'].includes(j.status))?.[0]??null,
getLatestDownload:async()=>{const x=latest();return x?{slot:x[0],job:x[1]}:null},
setEnabled:async enabled=>{setup=setup.mode==='download'?{...setup,enabled:false,downloadEnabled:enabled}:{...setup,enabled,downloadEnabled:false};return true},
setMode:async mode=>{if(setup.enabled||setup.downloadEnabled)return false;setup={...setup,mode,enabled:false,downloadEnabled:false};return true},
claim:async(slot,method,opts)=>{const old=jobs.get(slot);if(old&&downloadRetryState(old,slot,opts?.now)!=='due')return false;jobs.set(slot,{status:'claimed',ticket:null,method,attempt:old?2:1});return true},
record:async(slot,ticket)=>{jobs.get(slot).ticket=ticket;return true},
finish:async(slot,result)=>{jobs.set(slot,{...jobs.get(slot),...result});return true},
confirmDownload:async(slot,ticket)=>{const j=jobs.get(slot);if(j.ticket.id!==ticket.id||j.ticket.sha256!==ticket.sha256)return false;j.status='download-verified';return true},close(){}};
const make=()=>createOneSyncController({getScope:()=>scope,assertSession:s=>s===scope,isActive:()=>active,now:()=>time,getSnapshot:async()=>{if(changing)setup.downloadEnabled=false;if(readFail)throw Error('バックアップ元の取得に失敗 (HTTP 503)');return snapshot()},openStore:async()=>store,dispatchDownload:archive=>{if(fail)throw Error('blocked');dispatches.push(archive)}});
const c=make();
assert.equal((await c.status()).mode,'folder');
await assert.rejects(c.setMode('download',{explicitOptIn:true}),/BACKUP_PAUSE_REQUIRED/);
await c.setEnabled(false);await assert.rejects(c.setMode('download'),/MODE_CONFIRMATION_REQUIRED/);
await c.setMode('download',{explicitOptIn:true});assert.equal((await c.status()).enabled,false);
await c.setEnabled(true);assert.equal(setup.enabled,false);assert.equal(setup.downloadEnabled,true);assert.equal(await c.folderAccess(),null);
const r=await Promise.all([c.runIfDue({enabled:true}),make().runIfDue({enabled:true})]);
assert.deepEqual(r.map(x=>x.status).sort(),['download-requested','skipped']);
assert.equal(dispatches.length,1);assert.equal(permissionCalls,0);
const st=await c.status();assert.equal(st.jobStatus,'download-requested');assert.equal(st.lastVerifiedSlot,null);assert.equal(st.cloudSync,'unverified');
const a=dispatches[0],file=new File([a.bytes],a.name);
assert.match(a.name,/^tk-kakeibo-download-stage-[0-9a-f-]{36}\.tkb$/);
assert.equal(st.latestDownload.name,a.name);
const corrupt=a.bytes.slice();corrupt[10]^=1;
await assert.rejects(c.verifyDownloaded({file:new File([corrupt],a.name)}),/BACKUP_HASH_MISMATCH/);
assert.equal((await c.status()).jobStatus,'download-requested');
await assert.rejects(c.verifyDownloaded({file:new File([a.bytes],'wrong.tkb')}),/INVALID_BACKUP_FILE/);
assert.deepEqual(await c.verifyDownloaded({file}),{slot:'2026-12-21',status:'download-verified',cloudSync:'unverified'});
assert.equal((await c.status()).lastVerifiedSlot,'2026-12-21');
assert.equal((await c.inspectRestore({file,recoveryCode})).applied,false);
assert.throws(()=>backupFileId(a.name,'production:fixture'),/INVALID_BACKUP_FILE/);
assert.equal(backupFileId(downloadBackupName('00000000-0000-0000-0000-000000000000','production:fixture'),'production:fixture'),'00000000-0000-0000-0000-000000000000');
await c.setEnabled(false);await c.setMode('folder',{explicitOptIn:true});await c.setEnabled(true);assert.equal((await c.runIfDue({enabled:true})).status,'skipped');assert.equal(permissionCalls,0);
await c.setEnabled(false);await c.setMode('download',{explicitOptIn:true});await c.setEnabled(true);
time+=86400000;fail=true;assert.equal((await c.runIfDue({enabled:true})).status,'review');assert.equal((await c.runIfDue({enabled:true})).status,'skipped');fail=false;
time+=86400000;oversize=true;assert.equal((await c.runIfDue({enabled:true})).reason,'free-sync-size-limit');oversize=false;
time+=86400000;changing=true;assert.equal((await c.runIfDue({enabled:true})).status,'review');changing=false;
assert.equal(dispatches.length,1);
assert.deepEqual(summarizeBackupHistory('2026-12-22',[{slot:'2026-12-21',status:'download-verified'},{slot:'2026-12-22',status:'download-requested'}]).daily,['2026-12-21']);
assert.equal(backupHealthMessage({mode:'download',configured:true,enabled:true,slot:'2026-12-22',lastVerifiedSlot:'2026-12-21',jobStatus:'download-requested'},{permission:'denied'}),null);
assert.match(backupHealthMessage({mode:'download',configured:true,enabled:true,slot:'2026-12-29',lastVerifiedSlot:'2026-12-21',jobStatus:'download-requested'},null),/照合/);
let click=0,revoked=0;const anchor={click(){click++},remove(){}};
dispatchBackupDownload(a,{doc:{body:{appendChild(){}},createElement:()=>anchor},urlApi:{createObjectURL:b=>{assert.equal(b.size,a.bytes.length);return 'blob:synthetic'},revokeObjectURL:()=>revoked++},later:fn=>fn()});
assert.equal(click,1);assert.equal(revoked,1);assert.equal(anchor.download,a.name);
console.log('PASS: explicit paused mode switch, old-client flag disabled, shared daily slot, no folder access, request not success, hash/decrypt manual verification, scope-safe filenames, restore, size/stop/ambiguous guards, history and alert semantics');

// Safe retry is bounded, same JST day, and requires an explicit ticket-free RC27 record.
time+=86400000;await c.setEnabled(true);readFail=true;
const first=await c.runIfDue({enabled:true});assert.equal(first.reason,'source-http');
let state=await c.status();assert.equal(state.retryState,'waiting');assert.equal(state.failure.attempt,1);
assert.match(backupHealthMessage(state,null),/10分/);assert.match(backupFailureText(state.failure),/通信/);
assert.equal((await c.runIfDue({enabled:true})).status,'skipped');time+=DOWNLOAD_RETRY_DELAY-1;
assert.equal((await c.runIfDue({enabled:true})).status,'skipped');time++;
assert.equal((await c.status()).retryState,'due');
readFail=false;
const retried=await Promise.all([c.runIfDue({enabled:true}),make().runIfDue({enabled:true})]);
assert.deepEqual(retried.map(x=>x.status).sort(),['download-requested','skipped']);
assert.equal(dispatches.length,2);assert.equal((await c.status()).retryState,'none');
assert.equal((await c.runIfDue({enabled:true})).status,'skipped');
time+=86400000;readFail=true;await c.runIfDue({enabled:true});time+=DOWNLOAD_RETRY_DELAY;await c.runIfDue({enabled:true});
assert.equal((await c.status()).failure.attempt,2);time+=DOWNLOAD_RETRY_DELAY;assert.equal((await c.status()).retryState,'none');
assert.equal((await c.runIfDue({enabled:true})).status,'skipped');
const slot=(await c.status()).slot,job=jobs.get(slot);
for(const override of [{attempt:undefined},{attempt:1,ticket:{id:'uncertain'}},{attempt:1,phase:'write'},{attempt:1,reason:'free-sync-size-limit'},{attempt:1,status:'claimed'},{attempt:1,failedAt:time+1},{attempt:1,failedAt:time-86400000}])assert.equal(downloadRetryState({...job,...override},slot,time),'none');
assert.equal(backupFailureText({phase:'private value',reason:'secret URL'}),'原因の記録なし');
assert.equal(dispatches.length,2);
console.log('PASS: safe same-day retry, ten-minute cooldown, atomic concurrent claim, one retry maximum, legacy/uncertain/size/session guards, fixed diagnostic labels');
