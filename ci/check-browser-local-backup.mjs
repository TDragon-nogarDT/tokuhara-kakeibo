import assert from 'node:assert/strict';
import {createRecoveryMaterial,importRecoveryCode,sealLocalBackup,unsealLocalBackup,localFolderDestination,runLocalBackup,FOLDER_NAME} from './browser-local-backup.mjs';
const {key,recoveryCode}=await createRecoveryMaterial(),restoredKey=await importRecoveryCode(recoveryCode);
assert.equal(key.extractable,false);assert.equal(restoredKey.extractable,false);
const now=()=>Date.parse('2026-12-18T03:00:00.000Z');
const snapshot={schemaVersion:1,_version:2,_date:new Date(now()).toISOString(),
 'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),
 'tokuhara-month-2026-12-v2':JSON.stringify({variableExpenses:[{name:'fixture-only'}]})};
const a=await sealLocalBackup(snapshot,key);
assert(!new TextDecoder().decode(a.bytes).includes('fixture-only'));
assert.deepEqual(await unsealLocalBackup(a.bytes,restoredKey,{expectedHash:a.sha256,expectedId:a.id}),snapshot);
const other=await createRecoveryMaterial();
await assert.rejects(unsealLocalBackup(a.bytes,other.key),/DECRYPTION_FAILED/);
const damaged=a.bytes.slice();damaged[damaged.length-2]^=1;await assert.rejects(unsealLocalBackup(damaged,key,{expectedHash:a.sha256}),/BACKUP_HASH_MISMATCH/);
await assert.rejects(sealLocalBackup({...snapshot,_addonBackupStatus:'incomplete'},key),/INVALID_SNAPSHOT/);
await assert.rejects(importRecoveryCode('weak-password'),/INVALID_RECOVERY_CODE/);
function directory(mode='normal'){
 const files=new Map();
 const handle={kind:'directory',name:FOLDER_NAME,async queryPermission(){return mode==='denied'?'denied':'granted'},
  async getFileHandle(name,opts={}){
   if(!files.has(name)){if(!opts.create)throw new DOMException('missing','NotFoundError');files.set(name,new Uint8Array())}
   return {async getFile(){const b=files.get(name);return {size:b.length,arrayBuffer:async()=>b.slice().buffer}},
    async createWritable(){return {write:async b=>files.set(name,b.slice()),close:async()=>{if(mode==='lost')throw Error('uncertain');if(mode==='corrupt')files.get(name)[0]^=1},abort:async()=>{}}}}
  }
 };return {handle,files};
}
let folder=directory(),target=localFolderDestination(folder.handle);
await target.createOnly(a);assert.deepEqual(await target.readExact(a.id),a.bytes);
await assert.rejects(target.createOnly(a),/BACKUP_ALREADY_EXISTS/);
assert.throws(()=>localFolderDestination({...folder.handle,name:'Other'}),/WRONG_BACKUP_FOLDER/);
assert.throws(()=>localFolderDestination({...folder.handle,name:'OneSyncFiles'}),/WRONG_BACKUP_FOLDER/);
assert.throws(()=>localFolderDestination({...folder.handle,name:'Download'},{syntheticOneSync:true}),/WRONG_BACKUP_FOLDER/);
const synthetic=directory();synthetic.handle.name='OneSyncFiles';
const syntheticTarget=localFolderDestination(synthetic.handle,{syntheticOneSync:true});
await syntheticTarget.createOnly(a);assert.deepEqual(await syntheticTarget.readExact(a.id),a.bytes);
function fixture(mode){
 const d=directory(mode),records=new Map();let captures=0,session=true;
 const store={async claim(slot){if(records.has(slot))return false;records.set(slot,{status:'claimed',ticket:null});return true},
  async record(slot,ticket){records.get(slot).ticket=ticket;return true},
  async finish(slot,result){records.set(slot,result);return true}};
 return {d,records,get captures(){return captures},deps:{now,store,key,destination:localFolderDestination(d.handle),
  assertSession:()=>{if(!session)throw Error('session changed')},getSnapshot:async()=>{captures++;if(mode==='session-change')session=false;return snapshot}}};
}
let f=fixture('normal');
const results=await Promise.all([runLocalBackup(f.deps),runLocalBackup(f.deps)]);
assert.deepEqual(results.map(x=>x.status).sort(),['local-verified','skipped']);assert.equal(f.d.files.size,1);
assert.equal(results.find(r=>r.status==='local-verified').cloudSync,'unverified');
for(const [mode,phase] of [['lost','write'],['corrupt','verify'],['session-change','capture']]){
 f=fixture(mode);const result=await runLocalBackup(f.deps);assert.equal(result.status,'review');assert.equal(result.phase,phase);
 assert.equal((await runLocalBackup({...f.deps,assertSession:()=>{}})).status,'skipped');
}
f=fixture('denied');assert.equal((await runLocalBackup(f.deps)).status,'setup-required');assert.equal(f.captures,0);
console.log('PASS: browser encryption, independent recovery, folder guard, daily claim, local readback, no blind retry, session and permission failure');
