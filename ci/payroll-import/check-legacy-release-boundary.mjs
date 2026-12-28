// A regression *demonstration*: prove why annual data and monthly detail writes
// may not be enabled in production while old clients retain write access.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {emptyAnnual,updateAnnual,formSlip,amounts,annualKey} from './annual-core.mjs';
const root=path.resolve(process.argv[2]||'.');
const {prepareRestoreBackup}=await import(pathToFileURL(path.join(root,'backup-transport.mjs')));
const {tkValidateBackupData}=await import(pathToFileURL(path.join(root,'backup-integrity.mjs')));
const now='2026-12-23T03:00:00.000Z',k=annualKey(2026,'tocchan'),pk='personal_2026-12_tocchan',json=JSON.stringify;
const a=updateAnnual(emptyAnnual(2026,'tocchan'),{type:'upsert',slip:formSlip({...Object.fromEntries(amounts.map(k=>[k,''])),payment:'7000000',payerLabel:'合成勤務先',adjustmentStatus:'unknown',overlap:'independent'},{id:'00000000-0000-4000-8000-000000000001',now})},now);
const latest=updateAnnual(a,{type:'coverage',coverage:'all'},now);
const personal={expenses:[],income:100000,grossIncome:120000};
const details={salary:{schema:1,payMonth:'2026-11',basis:{gross:120000,net:100000},incomeTax:5000,residentTax:0,socialInsurance:15000,otherDeductions:null,adjustments:null,deductionTotal:null,nonTaxablePay:null,taxablePay:null,confirmedAt:now},bonus:null};
const state={'tokuhara-master-v2':json({fixedExpenses:[],subscriptions:[],savings:[]}),'tokuhara-month-2026-12-v2':json({variableExpenses:[]}),[pk]:json({...personal,payrollDetailsV1:details}),[k]:json(latest)};
const deps={tkRequireReadSession:()=> 'fixture',getAuthTok:async()=> 'fixture',getAppCheckTok:async()=> 'fixture',rootUrl:()=> 'loopback:',tkValidateBackupData,request:async(_url,o)=>{assert(!o.method||o.method==='GET');return{ok:true,headers:{get:()=>'"fixture"'},json:async()=>structuredClone(state)}}};
const original={schemaVersion:1,'tokuhara-master-v2':state['tokuhara-master-v2'],'tokuhara-month-2026-12-v2':state['tokuhara-month-2026-12-v2'],[pk]:json(personal)};
let plan=await prepareRestoreBackup(original,deps);
assert.equal(plan.target[k],state[k],'legacy restore without annual key retains key');
assert.equal(JSON.parse(plan.target[pk]).payrollDetailsV1,undefined,'legacy restore may drop details');
plan=await prepareRestoreBackup({...original,[k]:json(a)},deps);
assert.equal(JSON.parse(plan.target[k]).revision,a.revision,'legacy restore can regress annual revision without annual preview');
assert.notEqual(plan.target[k],state[k]);
console.log('PASS legacy risk reproduced with synthetic data: missing annual key retained; earlier annual revision can overwrite; missing monthly details can be dropped. NO writes executed.');
