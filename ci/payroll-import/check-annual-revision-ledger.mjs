// Actual old root restore transport + invented annual records. No PUTs.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {emptyAnnual,updateAnnual,formSlip,amounts} from './annual-core.mjs';
import {ledgerKey,readAnnualLedger,planAnnualAppend,mergeAnnualLedger} from './annual-revision-ledger.mjs';
const base=path.resolve(process.argv[2]||'.'),old=await import(pathToFileURL(path.join(base,'backup-transport.mjs'))),{tkValidateBackupData}=await import(pathToFileURL(path.join(base,'backup-integrity.mjs')));
const year=2026,person='tocchan',now='2026-12-23T03:00:00.000Z';
const original={'tokuhara-master-v2':'{"fixedExpenses":[],"subscriptions":[],"savings":[]}','tokuhara-month-2026-12-v2':'{"variableExpenses":[]}'};
const first=updateAnnual(emptyAnnual(year,person),{type:'upsert',slip:formSlip({...Object.fromEntries(amounts.map(k=>[k,''])),payment:'6000000',payerLabel:'架空勤務先',adjustmentStatus:'unknown',overlap:'independent'},{id:'00000000-0000-4000-8000-000000000001',now})},now);
const second=updateAnnual(first,{type:'coverage',coverage:'all'},now);
const third=updateAnnual(second,{type:'remove',id:first.slips[0].id},now);
const a=planAnnualAppend(await readAnnualLedger(original,year,person),first,year,person),state1={...original,[a.key]:a.raw};
const b=planAnnualAppend(await readAnnualLedger(state1,year,person),second,year,person),state2={...state1,[b.key]:b.raw};
const c=planAnnualAppend(await readAnnualLedger(state2,year,person),third,year,person),state3={...state2,[c.key]:c.raw};
assert.equal(a.expectedRaw,null);assert.equal(b.expectedRaw,null);assert.equal(c.expectedRaw,null);
tkValidateBackupData(state3);assert.equal((await readAnnualLedger(state3,year,person)).record.revision,3);
const deps={tkRequireReadSession:()=> 'fixture',getAuthTok:async()=> 'fixture',getAppCheckTok:async()=> 'fixture',rootUrl:()=> 'loopback:',tkValidateBackupData,request:async(_url,o)=>{assert(!o.method||o.method==='GET');return{ok:true,headers:{get:()=>'fixture'},json:async()=>structuredClone(state3)}}};
for(const prior of [original,state1,state2,state3]){
 const plan=await old.prepareRestoreBackup({schemaVersion:1,...prior},deps);
 const read=await readAnnualLedger(plan.target,year,person);
 assert.deepEqual(read.record,third);assert.deepEqual(read.keys,[a.key,b.key,c.key]);
 assert.deepEqual(await mergeAnnualLedger(state3,prior,year,person),state3);
}
assert.deepEqual(await mergeAnnualLedger(state1,state3,year,person),state3);
assert.throws(()=>planAnnualAppend({record:first,head:'a'.repeat(64)},third,year,person),/旧版/);
const contender=planAnnualAppend(await readAnnualLedger(state1,year,person),updateAnnual(first,{type:'coverage',coverage:'partial'},now),year,person);
assert.equal(contender.key,b.key,'Concurrent writers compete for one absent-value CAS key');
assert.notEqual(contender.raw,b.raw);
await assert.rejects(mergeAnnualLedger(state2,{[b.key]:contender.raw},year,person),/異なる内容/);
await assert.rejects(readAnnualLedger({...original,[b.key]:b.raw},year,person),/欠落/);
await assert.rejects(readAnnualLedger({...state2,[a.key]:JSON.stringify({...JSON.parse(a.raw),record:{...first,coverage:'partial'}})},year,person),/連鎖/);
assert.equal((await readAnnualLedger(state3,year,'sae')).record.revision,0);
assert.equal((await readAnnualLedger(state3,2025,person)).record.revision,0);
assert.equal(ledgerKey(year,person,2),b.key);
// Important limitation: an old app can still overwrite an unknown existing key
// if given an edited JSON backup. The hash link detects interior changes, not
// arbitrary terminal deletion/rewrites. The live rules have not been changed.
const tampered=await old.prepareRestoreBackup({schemaVersion:1,...state2,[b.key]:contender.raw},deps);
await assert.rejects(readAnnualLedger(tampered.target,year,person),/連鎖/);
console.log('PASS: actual old restore preserves revision 3 from original or rev1/2 backups; missing chain and conflicting revisions fail; no writes. Old edited backup risk remains.');
