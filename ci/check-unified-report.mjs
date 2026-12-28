import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {syntheticAcceptance} from './synthetic-acceptance.mjs';
const root=process.argv[2]||'.';
const {buildJointTransferAmounts,buildHouseholdReportSummary,calculateHouseholdTotals}=await import(pathToFileURL(path.resolve(root,'finance-core.mjs')).href);
const {recurringForMonth}=await import(pathToFileURL(path.resolve(root,'personal-recurring.mjs')).href);
const amounts=(a,b,month='2026-12')=>buildJointTransferAmounts({tocchanBalance:a,saeBalance:b},month);
assert.deepEqual(amounts(50366.5,50366.5),{tocchan:50367,sae:50366,total:100733});
assert.deepEqual(amounts(50366.5,50366.5,'2026-11'),{tocchan:50366,sae:50367,total:100733});
assert.deepEqual(amounts(-50366.5,-50366.5),{tocchan:-50366,sae:-50367,total:-100733});
assert.deepEqual(amounts(-.5,.5),{tocchan:0,sae:0,total:0});
assert.deepEqual(amounts(-.5,.5,'2026-11'),{tocchan:-1,sae:1,total:0});
assert.equal(amounts(NaN,5),null);assert.equal(amounts(1,2,'wrong'),null);
for(let a=-25;a<=25;a++)for(let b=-25;b<=25;b++)for(const month of ['2026-11','2026-12']){
 const x=a/4,y=b/4,q=amounts(x,y,month);
 assert(Number.isInteger(q.tocchan)&&Number.isInteger(q.sae));
 assert.equal(q.total,Math.round(x+y)||0);
 assert(Math.abs(q.tocchan-x)<1&&Math.abs(q.sae-y)<1);
}
const f=syntheticAcceptance(),totals=calculateHouseholdTotals(f.master,f.joint,true);
const personalData={tocchan:f.personalA,sae:f.personalB};
const recurringByPerson=Object.fromEntries(Object.entries(personalData).map(([person,d])=>[person,recurringForMonth(f.master,person,f.month,d._recurringSnapshot,f.month)]));
const fixed=JSON.stringify({totals,personalData,recurringByPerson});
const input={totals,personalData,recurringByPerson,jointKnown:true,personalLoaded:true};
const summary=buildHouseholdReportSummary(input);
assert.equal(summary.income,230000);assert.equal(summary.personalSpending,1500);
assert.equal(summary.jointSpending,13800);assert.equal(summary.netSpending,15300);
assert.equal(summary.net,214700);assert.equal(summary.savingsSetting,2000);
assert.equal(summary.complete,true);
assert.equal(buildHouseholdReportSummary({...input,jointKnown:false}).complete,false);
assert.equal(buildHouseholdReportSummary({...input,personalLoaded:false}).spendingRate,null);
assert.equal(buildHouseholdReportSummary({...input,personalData:{tocchan:f.personalA,sae:{income:0,bonus:100}}}).complete,false);
assert.equal(JSON.stringify({totals,personalData,recurringByPerson}),fixed);
console.log('PASS: monthly alternating whole-yen allocation incl refunds/mixed signs, aggregate invariant, reconciled salary+bonus and recurring expenses, missing data, no mutation');

const {buildHouseholdYearOverview}=await import(pathToFileURL(path.resolve(root,'finance-core.mjs')).href);
const nextMonth='2027-01';
const annualInput={year:'2026',currentMonth:f.month,records:{[f.month]:f.joint,[f.prior]:{variableExpenses:[]},[nextMonth]:f.joint},personalRecords:{[f.month]:personalData,[f.prior]:personalData,[nextMonth]:personalData},master:f.master,recurringByMonth:{[f.month]:recurringByPerson}};
const annual=buildHouseholdYearOverview(annualInput);
assert.equal(annual.months.length,12);
assert.equal(annual.covered,1);assert.equal(annual.income,230000);assert.equal(annual.netSpending,15300);assert.equal(annual.net,214700);
assert(annual.months.find(m=>m.month===f.prior).reason);
assert(!annual.months.some(m=>m.month===nextMonth));
const histor={...f.joint,_masterSnapshot:{...f.master}};
const priorPersonal=Object.fromEntries(Object.entries(personalData).map(([p,d])=>[p,{...d,_recurringSnapshot:[]}]));
const annual2=buildHouseholdYearOverview({...annualInput,records:{...annualInput.records,[f.prior]:histor},personalRecords:{...annualInput.personalRecords,[f.prior]:priorPersonal}});
assert.equal(annual2.covered,2);
assert.equal(annual2.net,annual.net+230000-13800-500);
assert.equal(buildHouseholdYearOverview({...annualInput,year:'2027'}).months.length,0);
assert.equal(buildHouseholdReportSummary({...input,personalData:{...personalData,sae:{income:0,grossIncome:100000}}}).complete,false);
console.log('PASS: annual calendar-month matched coverage, missing historic snapshots, no future values, gross-only input not treated as net salary');

assert.equal(annual.balanceRate,214700/230000);
assert.deepEqual(annual.breakdown,{jointFixed:10000,subscriptions:0,jointVariable:3800,tocchanRecurring:1000,tocchanVariable:500,saeRecurring:0,saeVariable:0,otherIncome:0,ordinaryVariable:4300,specialVariable:0});
assert.equal(annual.variableParts.reduce((sum,p)=>sum+p.total,0),4300);
const mix=structuredClone(annualInput);
mix.records[f.month].variableExpenses.push(
 {total:500,category:'food',special:true,items:[{total:300,category:'food',subcategory:'snack'},{total:200,category:'dining'}]},
 {total:-100,category:'food'}, {total:-1000,isIncome:true,category:'gift'},
 {total:80,category:'food',items:[{total:10,category:'food'}]});
mix.personalRecords[f.month].tocchan.expenses.push({total:-250,isIncome:true,category:'gift'},{total:200,category:'entertainment',special:true});
const frozen=JSON.stringify(mix),a=buildHouseholdYearOverview(mix);
assert.equal(a.netSpending,14730);
assert.equal(a.breakdown.otherIncome,1250);
assert.equal(a.breakdown.specialVariable,700);
assert.equal(a.breakdown.ordinaryVariable,4280);
assert.equal(a.variableParts.reduce((sum,p)=>sum+p.total,0),4980);
assert.equal(a.variableParts.find(p=>p.category==='unclassified').total,80);
assert(!a.variableParts.some(p=>p.category==='gift'));
assert.equal(a.balanceRate,a.net/a.income);
assert.equal(JSON.stringify(mix),frozen);
const bad=structuredClone(annualInput);bad.personalRecords[f.month].sae.expenses=[{total:'100'}];
assert.equal(buildHouseholdYearOverview(bad).covered,0);
const missing=structuredClone(annualInput);delete missing.recurringByMonth[f.month].sae;
assert.equal(buildHouseholdYearOverview(missing).covered,0);
const invalid=structuredClone(annualInput);invalid.records[f.month].fixedOverrides={'test-fixed':{total:'500'}};
assert.equal(buildHouseholdYearOverview(invalid).covered,0);
console.log('PASS: annual expense reconciliation, positive/negative rows, separate other income, fixed and recurring costs, category integrity, missing/corrupt records, balance rate and immutable inputs');
