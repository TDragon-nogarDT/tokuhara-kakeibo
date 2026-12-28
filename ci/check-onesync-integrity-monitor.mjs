// Exact-file integrity monitor, no real files, credentials, permission prompts or network.
import assert from 'node:assert/strict';
import {createOneSyncController} from '../onesync-controller.mjs';
import {createOneSyncRuntime,backupHealthMessage} from '../onesync-panel.mjs';
import {FOLDER_NAME} from '../onesync-crypto.mjs';
const slot='2026-12-28',id='12345678-1234-1234-1234-123456789abc',bytes=new Uint8Array([1,2,3]);
const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
let scope='staging:synthetic',permission='granted',enabled=true,mode='folder',status='matched',fileReads=0,permissionCalls=0,closed=0,scenario='normal';
const handle={name:FOLDER_NAME,kind:'directory',async queryPermission(){permissionCalls++;if(scenario==='pause')enabled=false;return permission},async getFileHandle(name,opts){assert.equal(name,'tk-kakeibo-'+id+'.tkb');assert.deepEqual(opts,{create:false});if(status==='missing')throw Object.assign(Error('missing'),{name:'NotFoundError'});return {async getFile(){fileReads++;const content=status==='mismatch'?new Uint8Array([4,5,6]):bytes;return {size:content.byteLength,arrayBuffer:async()=>content.buffer};}}},requestPermission(){throw Error('must not prompt')}};
const controller=createOneSyncController({getScope:()=>scope,assertSession:s=>s===scope,isActive:()=>true,getSnapshot(){throw Error('must not capture')},openStore:async()=>({getSetup:async()=>({mode,enabled,handle}),getLastVerified:async()=>slot,getJob:async()=>({status:'local-verified',ticket:{id,sha256:sha}}),close(){closed++}})});
const auto=()=>controller.verifyLatest({automatic:true,expectedSlot:slot});
assert.equal((await auto()).status,'matched');assert.equal(fileReads,1);
status='mismatch';assert.equal((await auto()).status,'mismatch');status='missing';assert.equal((await auto()).status,'missing');
const before=fileReads;permission='prompt';assert.equal((await auto()).status,'permission-required');assert.equal(fileReads,before);
permission='granted';enabled=false;const p=permissionCalls;assert.equal((await auto()).status,'not-ready');assert.equal(permissionCalls,p);assert.equal(fileReads,before);
enabled=true;mode='download';assert.equal((await auto()).status,'not-ready');assert.equal(permissionCalls,p);mode='folder';
assert.equal((await controller.verifyLatest({automatic:true,expectedSlot:'2026-12-27'})).status,'not-ready');assert.equal(permissionCalls,p);
scenario='pause';assert.equal((await auto()).status,'not-ready');assert.equal(fileReads,before);scenario='normal';enabled=true;assert(closed>=8);
let day=slot,last=slot,job='local-verified',checks=0,saves=0,visible='visible',release=null,online=true,uid='synthetic',result='missing',pauseDuringCheck=false;
const doc={get visibilityState(){return visible},addEventListener(){},removeEventListener(){}};
const win={isSecureContext:true,crypto:{subtle:{}},indexedDB:{},showDirectoryPicker(){throw Error('must not prompt')},navigator:{get onLine(){return online}},addEventListener(){},removeEventListener(){},setInterval(){return 1},clearInterval(){}};
const runtime=createOneSyncRuntime({win,doc,getProjectId:()=> 'tokuhara-kakeibo-staging',requireSession:()=>uid,getSnapshot(){throw Error('must not capture')},controllerFactory:()=>({
 status:async()=>({configured:true,enabled,mode,slot:day,jobStatus:job,lastVerifiedSlot:last,lastVerifiedMethod:'folder'}),
 verifyLatest:async opts=>{assert.deepEqual(opts,{automatic:true,expectedSlot:day});checks++;if(pauseDuringCheck)enabled=false;if(release)return new Promise(r=>{release=r});return {slot:day,status:result,cloudSync:'unverified'};},
 runIfDue:async()=>{saves++;job='local-verified';last=day;return {status:'local-verified'};},folderAccess:async()=>({permission:'granted'})
})});
const alerts=[];runtime.subscribeHealth(()=>alerts.push(runtime.getHealth()));
await runtime.tick();assert.match(runtime.getHealth(),/見つかりません/);assert.equal(checks,1);assert.equal(saves,0);
await Promise.all([runtime.tick(),runtime.tick()]);assert.equal(checks,1);assert.equal(alerts.length,1);
await runtime.recordManualCheck('staging:synthetic',{slot:day,status:'matched'});assert.equal(runtime.getHealth(),null);assert.equal(checks,1);
day='2026-12-29';last=day;result='permission-required';await runtime.tick();assert.equal(checks,2);assert.equal(runtime.getHealth(),null);
await runtime.tick();assert.equal(checks,2);result='mismatch';await runtime.refreshAfterPermission();assert.equal(checks,3);assert.match(runtime.getHealth(),/一致しません/);
day='2026-12-30';job='not-attempted';await runtime.tick();assert.equal(saves,1);assert.equal(checks,3);assert.equal(runtime.getHealth(),null); // verified write needs no duplicate recheck
enabled=false;await runtime.tick();assert.equal(checks,3);assert.equal(saves,1);enabled=true;
day='2026-12-31';last=day;mode='download';job='download-verified';await runtime.tick();assert.equal(checks,3);mode='folder';job='local-verified';
visible='hidden';await runtime.tick();assert.equal(checks,3);visible='visible';
release=true;const pending=runtime.tick();for(let i=0;i<30&&typeof release!=='function';i++)await Promise.resolve();assert.equal(typeof release,'function');uid='different';release({slot:day,status:'missing'});release=null;await pending;assert.equal(runtime.getHealth(),null);
pauseDuringCheck=true;await runtime.tick();assert.equal(runtime.getHealth(),null);assert.equal(enabled,false);pauseDuringCheck=false;
const download={configured:true,enabled:true,mode:'download',slot:'2026-12-28',jobStatus:'download-requested',lastVerifiedSlot:'2026-12-29'};
assert.match(backupHealthMessage(download,null),/未来/);assert.match(backupHealthMessage({...download,lastVerifiedSlot:'invalid'},null),/日付/);
console.log('PASS: automatic exact-file integrity, missing/mismatch warning, no prompt or writes, once per generation, manual refresh, pause and session guards; download date anomaly');
