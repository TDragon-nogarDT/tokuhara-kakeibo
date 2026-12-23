import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {integrateBackupIntegrity,integrateBackupTransport} from './integrate-annual-backup.mjs';
import {createDetail,detailDraft} from './payroll-details.mjs';
import {emptyAnnual,updateAnnual,formSlip,amounts,annualKey} from './annual-core.mjs';
import {readAnnualLedger,planAnnualAppend} from './annual-revision-ledger.mjs';
const root=path.resolve(process.argv[2]??'.'),here=path.dirname(fileURLToPath(import.meta.url)),temp=fs.mkdtempSync(path.join(os.tmpdir(),'annual-backup-'));
const read=name=>fs.readFileSync(path.join(root,name),'utf8'),mod=async name=>import(pathToFileURL(path.join(temp,name)).href);
try{
 fs.mkdirSync(path.join(temp,'payroll-import'));
 for(const name of ['annual-core.mjs','annual-backup.mjs','annual-revision-ledger.mjs','payroll-details.mjs','monthly-detail-ledger.mjs','core.mjs'])fs.copyFileSync(path.join(here,name),path.join(temp,'payroll-import',name));
 const integrated=process.argv.includes('--integrated');
 if(integrated){
  for(const file of ['backup-integrity.mjs','backup-transport.mjs','payroll-feature.mjs'])fs.copyFileSync(path.join(root,file),path.join(temp,file));
 }else{
  fs.writeFileSync(path.join(temp,'backup-integrity.mjs'),integrateBackupIntegrity(read('backup-integrity.mjs')));
  fs.writeFileSync(path.join(temp,'backup-transport.mjs'),integrateBackupTransport(read('backup-transport.mjs')));
 }
 fs.copyFileSync(path.join(root,'onesync-crypto.mjs'),path.join(temp,'onesync-crypto.mjs'));
 const {tkValidateBackupData,tkRestoreDeepEqual}=await mod('backup-integrity.mjs');
 const {exportBackupSnapshot,prepareRestoreBackup,restoreBackupAtomically}=await mod('backup-transport.mjs');
 const {createRecoveryMaterial,sealLocalBackup,unsealLocalBackup}=await mod('onesync-crypto.mjs');
 const orig=await import(pathToFileURL(path.join(root,'onesync-crypto.mjs')).href);
 const now='2026-12-23T03:00:00.000Z';
 const record=(year,person,payment)=>updateAnnual(emptyAnnual(year,person),{type:'upsert',slip:formSlip({...Object.fromEntries(amounts.map(k=>[k,''])),payment:String(payment),payerLabel:'合成勤務先',adjustmentStatus:'unknown',overlap:'independent'},{id:'00000000-0000-4000-8000-000000000001',now})},now);
 const a=record(2026,'tocchan',7654321),b=record(2026,'sae',1234567),k=annualKey(2026,'tocchan'),k2=annualKey(2026,'sae');
 const latest=updateAnnual(a,{type:'coverage',coverage:'all'},now);
 const json=JSON.stringify,base={'tokuhara-master-v2':json({fixedExpenses:[],subscriptions:[],savings:[]}), 'tokuhara-month-2026-12-v2':json({variableExpenses:[]}),personal_2026_12_tocchan:undefined};
 delete base.personal_2026_12_tocchan;
 base['personal_2026-12_tocchan']=json({expenses:[],income:100000});
 const snapshot=data=>({...data,schemaVersion:1,_version:2,_date:now});
 let live={...base,[k]:json(latest),[k2]:json(b),'tokuhara-other-extension-v1':json({test:true}),_diagnostic_ping_v1:'probe'},uid='fixture',etag=1,writes=0,pre=null,failRace=false,cleared=0;
 const deps={tkRequireReadSession:expected=>{if(expected&&uid!==expected)throw Error('auth');return uid;},isOffline:()=>false,getAuthTok:async()=>uid,getAppCheckTok:async()=> 'fixture-token',rootUrl:token=>'loopback:'+token,tkValidateBackupData,request:async(url,opts)=>{
  assert.equal(url,'loopback:fixture');assert.equal(opts.headers['X-Firebase-AppCheck'],'fixture-token');
  if(opts.method==='PUT'){assert.equal(opts.headers['if-match'],'"'+etag+'"');if(failRace)return {status:412,ok:false};live=JSON.parse(opts.body);etag++;writes++;}
  return {ok:true,status:200,headers:{get:()=>'"'+etag+'"'},json:async()=>structuredClone(live)};
 }};
 const exported=await exportBackupSnapshot({},deps);assert.equal(exported[k],json(latest));assert.equal(exported[k2],json(b));assert.equal(exported._diagnostic_ping_v1,undefined);
 const {key}=await createRecoveryMaterial(),scope='staging:fixture';
 const sealed=await sealLocalBackup(exported,key,{scope});
 assert(!new TextDecoder().decode(sealed.bytes).includes('7654321'));
 assert.deepEqual(await unsealLocalBackup(sealed.bytes,key,{expectedScope:scope,expectedHash:sealed.sha256}),exported);
 assert.deepEqual(await orig.unsealLocalBackup(sealed.bytes,key,{expectedScope:scope}),exported);
 await assert.rejects(()=>unsealLocalBackup(sealed.bytes,key,{expectedScope:'production:fixture'}));
 for(const invalid of [{...a,sourcePdf:'sensitive'},{...a,year:2025},{...a,person:'sae'},{...a,revision:0},{...a,slips:[{...a.slips[0],payment:-1}]},{...a,slips:[{...a.slips[0],overlap:'included',includedBy:a.slips[0].id}]}]){
  assert.throws(()=>tkValidateBackupData({...base,[k]:json(invalid)}));await assert.rejects(()=>sealLocalBackup(snapshot({...base,[k]:json(invalid)}),key,{scope}));
 }
 assert.throws(()=>tkValidateBackupData({...base,'tokuhara-income-tax-bad':json(a)}));
 await assert.rejects(()=>prepareRestoreBackup(snapshot(base),deps),/源泉徴収票/);
 await assert.rejects(()=>prepareRestoreBackup(snapshot({...base,[k]:json(latest)}),deps),/源泉徴収票/);assert.equal(writes,0);
 const old=snapshot({...base,[k]:json(a),[k2]:json(b)});
 const review=(await prepareRestoreBackup(old,deps)).annualReview;
 assert.equal(review.summary.records,2);assert.equal(review.summary.slips,2);assert.equal(review.summary.rollback,1);assert(!json(review.summary).includes('7654321'));
 const restore=(incoming,token)=>restoreBackupAtomically(incoming,{...deps,tkPrepareRestoreBackup:b=>prepareRestoreBackup(b,{...deps,expectedAnnualPreview:token}),tkRestoreDeepEqual,writePreRestoreBackup:raw=>{pre=JSON.parse(raw)},tkCloudBaselines:new Map([['x',1]]),clearCache:()=>cleared++});
 await assert.rejects(()=>restore(old,'wrong'),/復元テスト/);assert.equal(writes,0);
 await assert.rejects(()=>restore({...old,'personal_2026-12_tocchan':json({expenses:[],income:120000})},review.token),/復元テスト/);assert.equal(writes,0);
 live[k]=json(updateAnnual(latest,{type:'coverage',coverage:'unknown'},now));etag++;
 await assert.rejects(()=>restore(old,review.token),/復元テスト/);assert.equal(writes,0);
 const fresh=(await prepareRestoreBackup(old,deps)).annualReview;
 failRace=true;await assert.rejects(()=>restore(old,fresh.token),/別端末/);assert.equal(writes,0);failRace=false;
 const before=live[k];await restore(old,fresh.token);assert.equal(writes,1);assert.equal(live[k],json(a));assert.equal(pre[k],before);assert.equal(live['tokuhara-other-extension-v1'],json({test:true}));assert.equal(live._diagnostic_ping_v1,'probe');assert.equal(cleared,1);
 live={...base};assert.equal((await prepareRestoreBackup(snapshot(base),deps)).annualReview.summary.records,0);
 await restore(snapshot(base),(await prepareRestoreBackup(snapshot(base),deps)).annualReview.token);assert.equal(writes,1);
 const pk='personal_2026-12_tocchan',basic={income:100000,grossIncome:120000,expenses:[]};
 const detail=createDetail({...detailDraft(null),incomeTax: '0',socialInsurance:'20000'},'salary','2026-12',basic,now);
 const extended={...basic,payrollDetailsV1:{salary:detail,bonus:null}};
 live={...base,[pk]:json(extended)};
 const detailBackup=await exportBackupSnapshot({},deps),detailSealed=await sealLocalBackup(detailBackup,key,{scope});
 assert.deepEqual(await unsealLocalBackup(detailSealed.bytes,key,{expectedScope:scope}),detailBackup);
 assert.throws(()=>tkValidateBackupData({...base,[pk]:json({...extended,payrollDetailsV1:{salary:{...detail,sourcePdf:'no'},bonus:null}})}));
 await assert.rejects(()=>prepareRestoreBackup(snapshot(base),deps),/控除内訳/);
 const preserved=(await prepareRestoreBackup(detailBackup,deps)).annualReview;
 assert.equal(preserved.summary.detailRecords,1);assert.equal(preserved.summary.detailChanged,0);
 live[pk]=json({...extended,income:100001});
 await assert.rejects(()=>restore(detailBackup,preserved.token),/復元テスト/);
 assert.equal(writes,1);
 console.log('PASS: detail backup encrypted roundtrip, missing detail refusal, invalid schema, changed baseline and preview guard');
 const firstPlan=planAnnualAppend(await readAnnualLedger(base,2026,'tocchan'),a,2026,'tocchan');
 const ledger1={...base,[firstPlan.key]:firstPlan.raw};
 const secondPlan=planAnnualAppend(await readAnnualLedger(ledger1,2026,'tocchan'),latest,2026,'tocchan');
 const ledger2={...ledger1,[secondPlan.key]:secondPlan.raw};
 live={...ledger2};etag++;
 const ledgerExport=await exportBackupSnapshot({},deps);
 assert.equal(ledgerExport[secondPlan.key],secondPlan.raw);
 const ledgerEncrypted=await sealLocalBackup(ledgerExport,key,{scope});
 assert.deepEqual(await unsealLocalBackup(ledgerEncrypted.bytes,key,{expectedScope:scope}),ledgerExport);
 for(const older of [snapshot(base),snapshot(ledger1),snapshot(ledger2)]){
  const plan=await prepareRestoreBackup(older,deps);
  assert.equal(plan.annualReview.summary.records,1);assert.equal(plan.annualReview.summary.rollback,0);
  assert.deepEqual(plan.target,ledger2);
  await restore(older,plan.annualReview.token);
 }
 assert.equal(writes,1);
 const conflict=JSON.stringify({...JSON.parse(secondPlan.raw),record:updateAnnual(a,{type:'coverage',coverage:'partial'},now)});
 await assert.rejects(()=>prepareRestoreBackup(snapshot({...ledger2,[secondPlan.key]:conflict}),deps),/異なる内容/);
 await assert.rejects(()=>prepareRestoreBackup(snapshot({...base,[secondPlan.key]:secondPlan.raw}),deps),/欠落/);
 assert.throws(()=>tkValidateBackupData({...base,'tokuhara-payroll-annual-ledger-invalid':firstPlan.raw}));
 await assert.rejects(()=>prepareRestoreBackup(snapshot({...ledger2,[k]:json(a)}),deps),/混在/);
 live={...base,[secondPlan.key]:secondPlan.raw};await assert.rejects(()=>exportBackupSnapshot({},deps),/欠落/);
 assert.equal(writes,1);
 console.log('PASS: actual restore union/preview, encrypted ledger roundtrip, history gaps, overlap conflicts and old-format collision; no writes for identical target');
 console.log('PASS: annual JSON/encrypted backup, old-reader compatibility, strict schema, missing-key guard, restore preview identity, changed snapshot, CAS, and readback');
}finally{fs.rmSync(temp,{recursive:true,force:true});}
