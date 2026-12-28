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

const {buildHouseholdYearComparison}=await import(pathToFileURL(path.resolve(root,'finance-core.mjs')).href);
const previous='2025-11';
const prevPersonal=structuredClone(priorPersonal);
prevPersonal.tocchan.income=100000;
const prevJoint=structuredClone(histor);
prevJoint.variableExpenses=[{total:1000,category:'dining'},{total:-200,category:'entertainment'}];
const prevOverview=buildHouseholdYearOverview({...annualInput,year:'2025',records:{[previous]:prevJoint,'2025-12':prevJoint,'2025-10':prevJoint},personalRecords:{[previous]:prevPersonal,'2025-12':prevPersonal,'2025-10':prevPersonal}});
const cInput={year:'2026',currentMonth:f.month,currentOverview:annual2,previousOverview:prevOverview};
const cBefore=JSON.stringify(cInput),c=buildHouseholdYearComparison(cInput);
assert.equal(c.eligible,11);assert.equal(c.pairs.length,1);assert.equal(c.pairs[0].month,'2026-11');assert.equal(c.pairs[0].priorMonth,previous);
assert.equal(c.current.income,230000);assert.equal(c.previous.income,210000);
assert.equal(c.current.netSpending,14300);assert.equal(c.previous.netSpending,11300);
assert.equal(c.metrics.netSpending.delta,3000);assert.equal(c.metrics.netSpending.rate,3000/11300);
assert.equal(c.metrics.net.delta,17000);
const food=c.categories.find(g=>g.category==='food');assert.equal(food.current,3800);assert.equal(food.previous,1000);
assert.equal(food.delta,2800);assert.equal(food.parts.find(p=>p.category==='dining').previous,1000);
const refund=c.categories.find(g=>g.category==='entertainment');assert.equal(refund.current,0);assert.equal(refund.previous,-200);assert.equal(refund.rate,null);
assert(c.excluded.some(m=>m.month===f.month&&m.reason.includes('途中')));
assert(c.excluded.some(m=>m.month==='2026-10'&&m.reason.startsWith('対象年')));
assert.equal(JSON.stringify(cInput),cBefore);
const empty=buildHouseholdYearComparison({...cInput,previousOverview:{months:[]}});
assert.equal(empty.pairs.length,0);assert.equal(empty.metrics,null);assert.deepEqual(empty.categories,[]);
assert(empty.excluded.some(m=>m.month===f.prior&&m.reason.startsWith('前年')));
assert.equal(buildHouseholdYearComparison({...cInput,year:'2027'}).eligible,0);
assert.equal(buildHouseholdYearComparison({...cInput,currentMonth:'2027-01'}).eligible,12);
assert.equal(annual2.months.find(m=>m.month===f.prior).variableParts.reduce((n,p)=>n+p.total,0),4300);
console.log('PASS: same elapsed months only, prior-year gaps, signed refunds, legacy dining grouping, zero/negative base, no imputation, no mutation');


const {buildSharedBudgetReport}=await import(pathToFileURL(path.resolve(root,'finance-core.mjs')).href);
const budgetInput={month:f.month,currentMonth:f.month,master:{budgets:{food:3000,dining:1000,daily:0,health:100}},data:{variableExpenses:[
 {total:4000,category:'food',items:[{total:3500,category:'food'},{total:500,category:'dining'}]},
 {total:-100,category:'food'}, {total:700,category:'daily'}, {total:80,category:'food',items:[{total:10,category:'food'}]},
 {total:25000,category:'food',special:true},{total:-1000,category:'food',isIncome:true}
]}};
const budgetBefore=JSON.stringify(budgetInput),br=buildSharedBudgetReport(budgetInput);
assert.equal(br.status,'ready');assert.equal(br.ordinary,4680);assert.equal(br.special,25000);
assert.equal(br.totalBudget,4100);assert.equal(br.budgetedActual,3900);assert.equal(br.remaining,200);assert.equal(br.unbudgetedActual,780);assert.equal(br.exceeded,1);
assert.equal(br.categories[0].category,'food');assert.equal(br.categories[0].remaining,-400);
assert.equal(br.categories.find(x=>x.category==='dining').remaining,500);
assert.equal(br.categories.find(x=>x.category==='unclassified').actual,80);
assert.equal(br.categories.find(x=>x.category==='daily').budget,null);
assert.equal(br.categories.find(x=>x.category==='health').actual,0);
assert.equal(buildSharedBudgetReport({...budgetInput,month:f.prior}).status,'missing-budget');
assert.equal(buildSharedBudgetReport({...budgetInput,month:f.prior,data:{...budgetInput.data,_masterSnapshot:{budgets:{food:5000}}}}).totalBudget,5000);
assert.equal(buildSharedBudgetReport({...budgetInput,month:'2027-01'}).status,'future');
assert.equal(buildSharedBudgetReport({...budgetInput,loaded:false}).status,'loading');
assert.equal(buildSharedBudgetReport({...budgetInput,data:null}).status,'unavailable');
assert.equal(buildSharedBudgetReport({...budgetInput,master:{budgets:{food:-1}}}).status,'invalid-budget');
assert.equal(buildSharedBudgetReport({...budgetInput,master:{budgets:{food:0}}}).remaining,null);
assert.equal(buildSharedBudgetReport({...budgetInput,master:{budgets:{food:0}}}).unbudgetedActual,4680);
assert.equal(buildSharedBudgetReport({...budgetInput,data:{variableExpenses:[]}}).ordinary,0);
assert.equal(JSON.stringify(budgetInput),budgetBefore);
console.log('PASS: monthly budget scope, split items, deductions/refunds, excluded income and special expenses, unclassified, separate food/dining, past snapshot, future/missing/invalid records, no mutation');
