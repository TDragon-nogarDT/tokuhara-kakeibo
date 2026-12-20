import assert from 'node:assert/strict';
import {createOneSyncController,ONESYNC_FREE_MAX_BYTES} from './onesync-app-controller.mjs';
import {createRecoveryMaterial,FOLDER_NAME} from './browser-local-backup.mjs';
const now0=Date.parse('2026-12-19T03:00:00Z');
function fixture(){
 let permission='granted',time=now0,scope='staging:fixture',active=true,setup=null,captures=0,opens=0,large=false;
 const files=new Map(),jobs=new Map();
 const handle={kind:'directory',name:FOLDER_NAME,async queryPermission(){return permission},async getFileHandle(name,opts={}){
  if(!files.has(name)){if(!opts.create)throw new DOMException('missing','NotFoundError');files.set(name,new Uint8Array())}
  return {async getFile(){const b=files.get(name);return {name,size:b.length,arrayBuffer:async()=>b.slice().buffer}},
    async createWritable(){return {write:async b=>files.set(name,b.slice()),close:async()=>{},abort:async()=>{}}}};
 }};
 const snapshot=()=>({schemaVersion:1,_version:2,_date:new Date(time).toISOString(),
 'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),
 'tokuhara-month-2026-12-v2':JSON.stringify({variableExpenses:[{name:large?'x'.repeat(7_600_000):'synthetic-only'}]})});
 const deps={getScope:()=>scope,assertSession:s=>assert.equal(s,scope),isActive:()=>active,now:()=>time,getSnapshot:async()=>{captures++;return snapshot()},openStore:async()=>{opens++;return {
  getSetup:async()=>setup,getLastVerified:async()=>[...jobs].reverse().find(([slot,job])=>job.status==='local-verified')?.[0]??null,setEnabled:async enabled=>{if(!setup)return false;setup.enabled=enabled;return true},getJob:async slot=>jobs.get(slot),rememberSetup:async next=>{if(setup)return false;setup={...next,enabled:true};return true},
  claim:async slot=>{if(jobs.has(slot))return false;jobs.set(slot,{status:'claimed',ticket:null});return true},
  record:async(slot,ticket)=>{jobs.get(slot).ticket=ticket;return true},finish:async(slot,result)=>{jobs.set(slot,result);return true},close(){}}}};
 return {deps,handle,files,jobs,snapshot,get captures(){return captures},get opens(){return opens},setPermission(p){permission=p},nextDay(){time+=86400000},setScope(s){scope=s},setActive(s){active=s},large(){large=true}};
}
const f=fixture(),c=createOneSyncController(f.deps);
assert.equal((await c.runIfDue()).status,'disabled');assert.equal(f.opens,0);
assert.equal((await c.runIfDue({enabled:true})).status,'setup-required');
const enrollment=await c.beginEnrollment(),other=await c.beginEnrollment();
await assert.rejects(enrollment.confirm({reenteredCode:'wrong',handle:f.handle,explicitOptIn:true}),/RECOVERY_CONFIRMATION_REQUIRED/);
await assert.rejects(enrollment.confirm({reenteredCode:enrollment.recoveryCode,handle:f.handle,explicitOptIn:false}),/RECOVERY_CONFIRMATION_REQUIRED/);
await assert.rejects(enrollment.confirm({reenteredCode:enrollment.recoveryCode,handle:{...f.handle,name:'OneSyncFiles'},explicitOptIn:true}),/WRONG_BACKUP_FOLDER/);
assert.equal((await enrollment.confirm({reenteredCode:enrollment.recoveryCode,handle:f.handle,explicitOptIn:true})).status,'configured');
await assert.rejects(other.confirm({reenteredCode:other.recoveryCode,handle:f.handle,explicitOptIn:true}),/SETUP_EXISTS/);
await assert.rejects(c.beginEnrollment(),/SETUP_EXISTS/);
assert.equal((await c.verifyLatest()).status,'no-record');
f.setPermission('denied');assert.equal((await c.runIfDue({enabled:true})).status,'setup-required');assert.equal(f.captures,0);assert.equal(f.jobs.size,0);assert.equal(f.files.size,0);
f.setPermission('granted');
const results=await Promise.all([c.runIfDue({enabled:true}),c.runIfDue({enabled:true})]);
assert.deepEqual(results.map(r=>r.status).sort(),['local-verified','skipped']);assert.equal(f.captures,1);assert.equal(f.files.size,1);
assert.equal((await c.status()).jobStatus,'local-verified');assert.equal((await c.status()).cloudSync,'unverified');assert.equal((await c.status()).lastVerifiedSlot,'2026-12-19');
const [name,bytes]=[...f.files][0],file={name,size:bytes.length,arrayBuffer:async()=>bytes.slice().buffer};
assert.deepEqual(await c.verifyLatest(),{slot:'2026-12-19',status:'matched',cloudSync:'unverified'});
f.setPermission('denied');assert.equal((await c.verifyLatest()).status,'permission-required');f.setPermission('granted');
const changed=bytes.slice();changed[10]^=1;f.files.set(name,changed);assert.equal((await c.verifyLatest()).status,'mismatch');
f.files.delete(name);assert.equal((await c.verifyLatest()).status,'missing');assert.equal(f.files.size,0);
f.files.set(name,bytes);assert.equal((await c.verifyLatest()).status,'matched');assert.equal(f.captures,1);assert.equal(f.jobs.size,1);assert.equal(f.files.size,1);
const restored=await c.inspectRestore({file,recoveryCode:enrollment.recoveryCode});
assert.deepEqual(restored.snapshot,f.snapshot());assert.equal(restored.applied,false);assert.equal(restored.origin,'unverified');
await assert.rejects(c.inspectRestore({file,recoveryCode:(await createRecoveryMaterial()).recoveryCode}),/DECRYPTION_FAILED/);
await assert.rejects(c.inspectRestore({file:{...file,name:'tk-kakeibo-00000000-0000-0000-0000-000000000000.tkb'},recoveryCode:enrollment.recoveryCode}),/INVALID_ENCRYPTED_FILE/);
const reopened=createOneSyncController(f.deps);assert.equal((await reopened.runIfDue({enabled:true})).status,'skipped');
f.setActive(false);await assert.rejects(c.runIfDue({enabled:true}),/SESSION_OR_VISIBILITY_CHANGED/);f.setActive(true);
f.setScope('production:other');await assert.rejects(c.runIfDue({enabled:true}),/SESSION_OR_VISIBILITY_CHANGED/);
await assert.rejects(c.verifyLatest(),/SESSION_OR_VISIBILITY_CHANGED/);
await assert.rejects(createOneSyncController(f.deps).inspectRestore({file,recoveryCode:enrollment.recoveryCode}),/BACKUP_SCOPE_MISMATCH/);f.setScope('staging:fixture');
f.nextDay();await c.setEnabled(false);assert.equal((await reopened.runIfDue({enabled:true})).status,'disabled');assert.equal(f.files.size,1);await c.setEnabled(true);assert.equal((await reopened.runIfDue({enabled:true})).status,'local-verified');assert.equal(f.files.size,2);
f.nextDay();f.large();const over=await c.runIfDue({enabled:true});
assert.equal(ONESYNC_FREE_MAX_BYTES,10_000_000);assert.equal(over.status,'review');assert.equal(over.reason,'free-sync-size-limit');assert.equal(f.files.size,2);
assert.equal((await c.runIfDue({enabled:true})).status,'skipped');
console.log('PASS: app controller consent, independent recovery, scope and visibility, daily single claim, no overwrite, encrypted size limit, no blind retry');
