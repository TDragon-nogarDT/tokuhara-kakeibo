// Check the fixture using the exact shipped module implementations; no Firebase.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {syntheticAcceptance} from './synthetic-acceptance.mjs';
const root=process.argv[2]||'.';
const load=n=>import(pathToFileURL(path.resolve(root,n)).href);
const {calculateHouseholdTotals}=await load('finance-core.mjs');
const {recurringForMonth}=await load('personal-recurring.mjs');
const {monthlyAssetSummary,analyzeAssetChanges}=await load('asset-phase2b.mjs');
const {tkValidateBackupData,tkRestoreDeepEqual}=await load('backup-integrity.mjs');
const f=syntheticAcceptance(),e=f.expected;
const original=JSON.stringify(f);
tkValidateBackupData(f.data);
const total=calculateHouseholdTotals(f.master,f.joint);
assert.equal(total.variable.total,e.jointVariable);
assert.equal(total.expense.total,e.jointExpense);
assert.equal(total.grand.total,e.jointGrand);
assert.equal(total.tocchanBalance,e.eachBalance);assert.equal(total.saeBalance,e.eachBalance);
assert.equal(total.interPerson,e.interPerson);
const selected=recurringForMonth(f.master,'tocchan',f.month,null,f.month);
assert.equal(selected.length,1);
assert.equal(recurringForMonth(f.master,'tocchan',f.prior,[],f.month).length,0);
assert.equal([...f.personalA.expenses,...selected].reduce((a,b)=>a+b.total,0),e.personalExpenseA);
for(const [p,gross,net] of [[f.personalA,e.grossA,e.netA],[f.personalB,e.grossB,e.netB]]){
 assert.equal(p.grossIncome+p.grossBonus,gross);assert.equal(p.income+p.bonus,net);
}
const options={todayMonth:f.month};
const asset=monthlyAssetSummary(f.assets,f.snapshots[f.month],f.month,options);
assert.equal(asset.status,'complete');assert.equal(asset.assetTotal,e.asset);assert.equal(asset.liabilityTotal,e.liability);assert.equal(asset.netWorth,e.netWorth);
assert.equal(analyzeAssetChanges(f.assets,f.snapshots,f.month,options).netChange,e.netChange);
assert(tkRestoreDeepEqual(f.data,JSON.parse(JSON.stringify(f.data))));
assert.equal(JSON.stringify(f),original);
console.log('PASS: invented acceptance fixture, structural backup validation, household balances, recurring expenses and asset totals');
