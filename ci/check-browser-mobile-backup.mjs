import assert from 'node:assert/strict';
import {createRecoveryMaterial,unsealLocalBackup} from './browser-local-backup.mjs';
import {prepareMobileBackup,mobileBackupHandoff} from './browser-mobile-backup.mjs';
let time=Date.parse('2026-12-18T03:00:00.000Z'),session=true;
const now=()=>time,assertSession=()=>{if(!session)throw Error('session changed')},assertCurrentSession=()=>session;
const {key}=await createRecoveryMaterial();
const snapshot={schemaVersion:1,_version:2,_date:new Date(now()).toISOString(),
 'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),
 'tokuhara-month-2026-12-v2':JSON.stringify({variableExpenses:[{name:'synthetic-only'}]})};
let captures=0;
const getSnapshot=async()=>{captures++;return snapshot};
const prepare=()=>prepareMobileBackup({getSnapshot,assertSession,key,now});
const prepared=await prepare();assert.equal(prepared.syncCandidateSizeOk,true);
assert(!new TextDecoder().decode(await prepared.file.arrayBuffer()).includes('synthetic-only'));
assert.deepEqual(await unsealLocalBackup(new Uint8Array(await prepared.file.arrayBuffer()),key,{expectedId:prepared.id,expectedHash:prepared.sha256}),snapshot);
let shares=0,downloads=0,revoked=0,active=true,behavior='ok',laterFn;
const fakeNav={userActivation:{get isActive(){return active}},canShare:()=>true,share:({files})=>{
 shares++;assert.equal(files[0],prepared.file);
 return behavior==='ok'?Promise.resolve():Promise.reject(new DOMException('synthetic',behavior==='cancel'?'AbortError':'DataError'))
}};
const fakeDoc={body:{appendChild:a=>{assert(a.href.startsWith('blob:'));assert.equal(a.download,prepared.file.name)}},
 createElement:t=>{assert.equal(t,'a');return {click(){downloads++},remove(){}}}};
const fakeUrl={createObjectURL:f=>{assert.equal(f,prepared.file);return 'blob:synthetic'},revokeObjectURL:()=>{revoked++}};
const handoff=(nav=fakeNav)=>mobileBackupHandoff({prepared,assertCurrentSession,now,navigator:nav,document:fakeDoc,urlApi:fakeUrl,later:(f,ms)=>{assert.equal(ms,60000);laterFn=f}});
assert.throws(()=>mobileBackupHandoff({prepared:{...prepared,file:new File(['plaintext'],prepared.file.name,{type:'application/octet-stream'})},assertCurrentSession,now}),/INVALID_PREPARED_BACKUP/);
let h=handoff();
active=false;assert.throws(()=>h.share(),/USER_GESTURE_REQUIRED/);assert.equal(shares,0);active=true;
session=false;assert.throws(()=>h.download(),/SESSION_CHANGED/);session=true;
behavior='cancel';assert.equal((await h.share()).status,'prepared');assert.equal(shares,1);
behavior='ok';assert.deepEqual(await h.share(),{status:'shared-unverified',cloudSync:'unverified'});
assert.throws(()=>h.download(),/HANDOFF_ALREADY_ATTEMPTED/);
h=handoff({userActivation:{isActive:true},canShare:()=>false});assert.equal(h.canShare(),false);
assert.throws(()=>h.share(),/FILE_SHARE_UNAVAILABLE/);assert.equal(shares,2);
assert.deepEqual(h.download(),{status:'download-unverified',cloudSync:'unverified'});
assert.equal(downloads,1);assert.equal(revoked,0);laterFn();assert.equal(revoked,1);
h=handoff();behavior='unknown';assert.equal((await h.share()).status,'handoff-unknown');assert.throws(()=>h.share(),/HANDOFF_ALREADY_ATTEMPTED/);
time+=600001;h=handoff();assert.throws(()=>h.download(),/PREPARED_BACKUP_EXPIRED/);
await assert.rejects(prepare(),/STALE_SNAPSHOT/);
session=false;const before=captures;await assert.rejects(prepare(),/session changed/);assert.equal(captures,before);
console.log('PASS: encrypted mobile handoff, user gesture, session guarding, cancellation, unsupported share, download fallback, no false cloud success');
