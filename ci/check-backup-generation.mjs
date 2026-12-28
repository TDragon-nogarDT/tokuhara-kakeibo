// Only synthetic fixtures; cloud requests and KMS operations are never made.
import assert from 'node:assert/strict';
import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {nativeHousehold,manifest,assess,unseal,writeCandidate,verifyCandidate,backupHealth,retentionPlan} from './backup-generation.mjs';
const root=process.argv[2]||'.',load=n=>import(pathToFileURL(path.resolve(root,n)).href);
const {tkValidateBackupData:validate,tkRestoreDeepEqual:equal}=await load('backup-integrity.mjs');
const {prepareRestoreBackup,restoreBackupAtomically}=await load('backup-transport.mjs');
const {calculateHouseholdTotals}=await load('finance-core.mjs');
const testTime='2026-12-18T03:00:00.000Z',beforeTime='2026-12-17T03:00:00.000Z';
const row={id:'synthetic',name:'fixture only',total:300,tocchan:150,sae:150,date:'2026-12-03',method:'共同口座'};
const month='tokuhara-month-2026-12-v2',lock='tokuhara-locked-v1';
const current={
 'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[],advanceTransfer:0}),
 [month]:JSON.stringify({variableExpenses:[row],fixedOverrides:{}}),
 'personal_2026-12_sae':JSON.stringify({expenses:[]}),
 'tokuhara-asset-master-v1':JSON.stringify({accounts:[]}),
 'tokuhara-asset-2026-12-v1':JSON.stringify({month:'2026-12',balances:{}}),
 [lock]:'["2026-12"]',
 'tokuhara-addons-advance-donation-v1':'{"schema":2,"advances":[],"donations":[]}'
};
const rootFixture=data=>({households:{tokuhara_family_v1:{data:{...data,_write_epoch_v1:7,_diagnostic_ping_v1:'probe'}},other:{data:'excluded'}}});
const encode=data=>gzipSync(Buffer.from(JSON.stringify(rootFixture(data))));
const backup=nativeHousehold(encode(current),{capturedAt:testTime,validate});
assert(!Object.hasOwn(backup,'_write_epoch_v1'));
const legacyNative=rootFixture(current);delete legacyNative.households.tokuhara_family_v1.data._write_epoch_v1;
assert.deepEqual(nativeHousehold(gzipSync(Buffer.from(JSON.stringify(legacyNative))),{capturedAt:testTime,validate}),backup);
const invalidNative=rootFixture(current);invalidNative.households.tokuhara_family_v1.data._write_epoch_v1='7';assert.throws(()=>nativeHousehold(gzipSync(Buffer.from(JSON.stringify(invalidNative))),{capturedAt:testTime,validate}),/INVALID_HISTORY_INDEX/);
assert(equal(Object.fromEntries(Object.entries(backup).filter(([k])=>k!=='schemaVersion'&&!k.startsWith('_'))),current));
assert.throws(()=>nativeHousehold(gzipSync(Buffer.from('{}')),{capturedAt:testTime,validate}),/HOUSEHOLD_MISSING/);
assert.throws(()=>nativeHousehold(Buffer.from([31,139,0,0]),{capturedAt:testTime,validate}),/INVALID_GZIP/);
assert.throws(()=>nativeHousehold(encode({...current,unexpected:'{}'}),{capturedAt:testTime,validate}),/INVALID_SCHEMA/);
const prior=manifest({...backup,_date:beforeTime},validate),next=manifest(backup,validate);
assert.deepEqual(assess(prior,next),[]);
assert.deepEqual(assess(null,next),['INITIAL_BASELINE_REVIEW']);
assert(assess(next,prior).includes('STALE_CAPTURE'));
assert(assess(prior,{...next,keys:next.keys.filter(k=>k!==month)}).includes('MISSING_KEY'));
assert(assess({...prior,counts:{[month]:50}},next).includes('ROW_DROP'));
assert(assess(prior,{...next,keys:[...next.keys,'tokuhara-unknown-v1']}).includes('NEW_KEY_REVIEW'));
assert.deepEqual(assess(prior,{...next,keys:[...next.keys,'tokuhara-month-2027-01-v2']}),[]);
assert.throws(()=>manifest({...backup,_addonBackupStatus:'incomplete'},validate));
assert.throws(()=>manifest({...backup,unknown:'bad'},validate));
// Simulated KMS: separate interfaces, a random test KEK lives only in this process.
const kek=randomBytes(32);
const wrapKey=async dek=>{
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',kek,iv);
 return Buffer.concat([iv,c.update(dek),c.final(),c.getAuthTag()]);
};
const unwrapKey=async wrapped=>{
 const d=createDecipheriv('aes-256-gcm',kek,wrapped.subarray(0,12));
 d.setAuthTag(wrapped.subarray(-16));return Buffer.concat([d.update(wrapped.subarray(12,-16)),d.final()]);
};
const store=new Map(),commits=[];
let verified=prior;
const createOnly=async(id,bytes)=>{if(store.has(id))throw Error('exists');store.set(id,Buffer.from(bytes))};
const readExact=async id=>Buffer.from(store.get(id));
const commitVerified=async(record,expected)=>{assert(equal(verified,expected));commits.push(record);verified=record.manifest};
const deps={readExact,unwrapKey,validate,equal,commitVerified};
const ticket=await writeCandidate(backup,{validate,wrapKey,createOnly});
assert(!store.get(ticket.id).includes(Buffer.from('fixture only')));
assert(!store.get(ticket.id).includes(Buffer.from(month)));
await assert.rejects(()=>createOnly(ticket.id,Buffer.from('overwrite')),/exists/);
assert.equal((await verifyCandidate(ticket,{...deps,previous:prior})).status,'verified');
assert.equal(commits.length,1);
const retry=await writeCandidate(backup,{validate,wrapKey,createOnly});
assert.notEqual(retry.id,ticket.id);
assert.equal((await verifyCandidate(retry,{...deps,previous:verified})).status,'review');
assert.equal(commits.length,1);
const before=store.get(ticket.id);
store.set(ticket.id,Buffer.from(before));store.get(ticket.id)[30]^=1;
await assert.rejects(()=>verifyCandidate(ticket,{...deps,previous:verified}),/ARCHIVE_HASH_MISMATCH/);
store.set(ticket.id,before);
const altered=JSON.parse(before);altered.tag=randomBytes(16).toString('base64');const alteredBytes=Buffer.from(JSON.stringify(altered));
await assert.rejects(()=>unseal(alteredBytes,{expectedId:ticket.id,expectedHash:createHash('sha256').update(alteredBytes).digest('hex'),validate,equal,unwrapKey}),/DECRYPT_OR_VALIDATION_FAILED/);
await assert.rejects(()=>verifyCandidate(ticket,{...deps,previous:verified,unwrapKey:async()=>randomBytes(32)}),/DECRYPT_OR_VALIDATION_FAILED/);
for(const reason of ['permission','capacity'])await assert.rejects(()=>writeCandidate(backup,{validate,wrapKey,createOnly:async()=>{throw Error(reason)}}),new RegExp(reason));
assert.equal(commits.length,1);
assert.equal(backupHealth({lastVerifiedAt:testTime,now:new Date('2026-12-19T06:00:00Z')}),'BACKUP_OVERDUE');
assert.equal(backupHealth({lastVerifiedAt:testTime,now:new Date('2026-12-19T04:00:00Z')}),'HEALTHY');
assert.equal(backupHealth({lastVerifiedAt:testTime,now:new Date(testTime),notificationOk:false}),'NOTIFICATION_FAILED');
// Restore drill uses actual production transport with a synthetic in-memory database and explicit endpoint guard.
const recovered=(await unseal(before,{expectedId:ticket.id,expectedHash:ticket.sha256,validate,equal,unwrapKey})).backup;
let db={...current,[month]:'{"variableExpenses":[]}',[lock]:'[]',_diagnostic_ping_v1:'live-probe',_write_epoch_v1:7},etag=1,put=0,pre=null;
const prefix='https://synthetic.invalid/households/synthetic',url=prefix+'/data.json';
const tkRequireReadSession=()=> 'synthetic-user';
const request=async (u,opts)=>{
 assert.equal(opts.headers['X-Firebase-AppCheck'],'synthetic-appcheck');assert.equal(opts.cache,'no-store');
 if(u===prefix+'/payroll_history_anchor_v1.json'||u===prefix+'/data/_write_epoch_v1.json'){assert.equal(opts.method,'GET');assert.equal(opts.headers['X-Firebase-ETag'],undefined);return {ok:true,json:async()=>u.endsWith('payroll_history_anchor_v1.json')?null:db._write_epoch_v1};}
 assert.equal(u,url);
 if(opts.method==='PUT'){
  if(opts.headers['if-match']!==String(etag))return {status:412,ok:false};
  const next=JSON.parse(opts.body);assert.equal(next._write_epoch_v1,db._write_epoch_v1+1);put++;db=next;etag++;return {ok:true,status:200};
 }
 return {ok:true,status:200,headers:{get:()=>String(etag)},json:async()=>structuredClone(db)};
};
const tkPrepareRestoreBackup=b=>prepareRestoreBackup(b,{tkRequireReadSession,getAuthTok:async()=> 'synthetic-token',getAppCheckTok:async()=> 'synthetic-appcheck',rootUrl:()=>url,request,tkValidateBackupData:validate});
const restoreDeps={tkRequireReadSession,tkPrepareRestoreBackup,tkRestoreDeepEqual:equal,writePreRestoreBackup:s=>{pre=JSON.parse(s)},request,tkCloudBaselines:new Map(),clearCache(){}};
await restoreBackupAtomically(recovered,restoreDeps);
assert.equal(put,1);assert.equal(pre[lock],'[]');assert(!Object.hasOwn(pre,'_write_epoch_v1'));assert.equal(db[lock],current[lock]);
assert(equal(db,{...current,_diagnostic_ping_v1:'live-probe',_write_epoch_v1:8}));
assert(equal(calculateHouseholdTotals(JSON.parse(db['tokuhara-master-v2']),JSON.parse(db[month])),calculateHouseholdTotals(JSON.parse(current['tokuhara-master-v2']),JSON.parse(current[month]))));
await restoreBackupAtomically(recovered,restoreDeps);assert.equal(put,1);
const generations=Array.from({length:800},(_,i)=>({id:String(i),capturedAt:new Date(Date.UTC(2026,11,18-i,2)).toISOString(),verified:true}));
generations.push({id:'unverified',capturedAt:testTime,verified:false});
const plan=retentionPlan(generations);
assert(plan.keep.length<=66);
assert.equal(plan.keep.filter(x=>x.reasons.includes('daily')).length,30);
assert.equal(plan.keep.filter(x=>x.reasons.includes('weekly')).length,12);
assert.equal(plan.keep.filter(x=>x.reasons.includes('monthly')).length,24);
assert(plan.eligibleForReview.length>0);assert.deepEqual(plan.unverified,['unverified']);
assert(plan.keep.find(x=>x.id==='0').reasons.length===3);
kek.fill(0);
console.log('PASS: native gzip conversion, baseline coverage, unique encrypted archives, write/readback failures, retention of verified generation, health, isolated atomic restore and exact equality');
