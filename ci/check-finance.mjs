import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const load=n=>import(pathToFileURL(path.resolve(root,n)).href);
const {getActualAmount,calculateHouseholdTotals,selectPersonalRecurring}=await load('finance-core.mjs');
const {reconcileReceiptRows,receiptRowsSum,dateMatchesMonth}=await load('receipt-integrity.mjs');
const {computeShares}=await load('split-integrity.mjs');
const {validateJointMonthChange}=await load('month-integrity.mjs');
assert.equal(getActualAmount({amt:198,tax:'8'}),214);
assert.equal(getActualAmount({amt:105,tax:'10'}),116);
assert.equal(getActualAmount({amt:-50,tax:'inc'}),-50);
const rows=[{amt:'100',tax:'8',cat:'food',sp:'half'},{amt:'-10',tax:'inc',sp:'half'}];
const adjusted=reconcileReceiptRows(rows,100);
assert.equal(adjusted.state,'adjusted');
assert.equal(receiptRowsSum(adjusted.rows),100);
assert.equal(reconcileReceiptRows(rows,200).state,'review');
assert.equal(dateMatchesMonth('2026-12','2027-01-01'),false);
assert.equal(dateMatchesMonth('2026-02','2026-02-29'),false);
const share=computeShares({amt:'101',tax:'inc',sp:'half'});
assert.equal(share.valid,true);assert.equal(share.tc+share.sa,101);
const zero=computeShares({amt:'100',tax:'inc',sp:'custom',tc:'0',sa:'100'});
assert.equal(zero.valid,true);assert.equal(zero.tc,0);
assert.equal(computeShares({amt:'100',tax:'inc',sp:'custom',tc:'50',sa:'60'}).valid,false);
const master={advanceTransfer:0,fixedExpenses:[],subscriptions:[],savings:[]};
const data={variableExpenses:[{total:100,tocchan:50,sae:50,method:'共同口座'},{total:200,tocchan:100,sae:100,method:'とっくん'},{total:300,tocchan:150,sae:150,method:'さえさん',settled:true}]};
const total=calculateHouseholdTotals(master,data);
assert.equal(total.tocchanBalance,50);assert.equal(total.saeBalance,50);assert.equal(total.interPerson,100);
const live=[{total:200}],old=[{total:100}];
assert.equal(selectPersonalRecurring({month:'2026-12',currentMonth:'2026-12',person:'tocchan',master:{personalRecurring:{tocchan:live}},personalData:{_recurringSnapshot:old}}),live);
assert.equal(selectPersonalRecurring({month:'2026-11',currentMonth:'2026-12',person:'tocchan',master:{personalRecurring:{tocchan:live}},personalData:{_recurringSnapshot:old}}),old);
assert.throws(()=>validateJointMonthChange('2026-12',JSON.stringify({variableExpenses:[{id:'1'},{id:'2'}]}),{variableExpenses:[]}));
assert.throws(()=>validateJointMonthChange('2026-12',null,{variableExpenses:[{id:'1',date:'2027-01-01'}]}));
console.log('PASS: finance, receipt, split, month protection smoke tests');

 // Verify all six UI paths directly in the actual bundle, including 0 and missing values.
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const zeroPaths=[
 ['((n==null?void 0:n.advanceTransfer)??23e4)',1,{n:{advanceTransfer:0}},{n:null},{n:{advanceTransfer:12345}}],
 ['(R==null?void 0:R.advanceTransfer)??23e4',2,{R:{advanceTransfer:0}},{R:null},{R:{advanceTransfer:12345}}],
 ['(l==null?void 0:l.advance)??(propMaster==null?void 0:propMaster.advanceTransfer)??23e4',1,{l:{advance:0},propMaster:{advanceTransfer:230000}},{l:null,propMaster:null},{l:null,propMaster:{advanceTransfer:12345}}],
 ['propMaster.advanceTransfer??23e4',1,{propMaster:{advanceTransfer:0}},{propMaster:{}},{propMaster:{advanceTransfer:12345}}],
 ['(propSharedAmount===0||propSharedAmount==="0"?0:Number(propSharedAmount)||23e4)',1,{propSharedAmount:0},{propSharedAmount:undefined},{propSharedAmount:12345}]
];
for(const [expr,count,zero,missing,normal] of zeroPaths){
 assert.equal(html.split(expr).length-1,count,'Expected advance transfer path changed; review test');
 for(const [scope,want] of [[zero,0],[missing,230000],[normal,12345]])assert.equal(vm.runInNewContext('('+expr+')',scope),want);
}
assert(!/(?:advanceTransfer\s*\|\|\s*23e4|\)\s*\|\|\s*23e4)/.test(html.replace('Number(propSharedAmount)||23e4','Number(propSharedAmount) /* fallback checked above */')),'Old zero-losing fallback remains');
assert.equal(calculateHouseholdTotals({advanceTransfer:230000,fixedExpenses:[],subscriptions:[],savings:[]},{_masterSnapshot:{advanceTransfer:0},variableExpenses:[]}).advance,0);
console.log('PASS: six advance transfer UI paths preserve explicit zero; default and normal values preserved; zero snapshot');

const {buildSharedSpendingInsight,buildSharedYearReport}=await load('finance-core.mjs');
const row=(date,total,extra={})=>({date,total,...extra});
const cur={variableExpenses:[row('2026-12-01',1000),row('2026-12-19',900),row('2026-12-19',-100),row('2026-12-01',700,{special:true}),row('2026-12-01',-500,{isIncome:true}),row('2026-12-20',999)]};
const prev={variableExpenses:[row('2026-11-19',1400),row('2026-11-20',700)]};
const report=buildSharedSpendingInsight({month:'2026-12',today:'2026-12-19',data:cur,previousData:prev});
assert.equal(report.actualToDate,1800);assert.equal(report.forecast,2937);
assert.deepEqual(report.comparison,{previousMonth:'2026-11',throughDay:19,current:1800,previous:1400,difference:400});
assert.equal(buildSharedSpendingInsight({month:'2026-12',today:'2026-12-19',data:cur}).comparison,null);
assert.equal(buildSharedSpendingInsight({month:'2027-01',today:'2026-12-19',data:cur}),null);
assert.equal(buildSharedSpendingInsight({month:'2026-12',today:'2026-12-19',data:{variableExpenses:[]}}).forecast,null);
assert.equal(buildSharedSpendingInsight({month:'2026-12',today:'2026-12-19',data:{variableExpenses:[row('2026-12-32',99)]},previousData:prev}).forecast,null);
const short=buildSharedSpendingInsight({month:'2024-03',today:'2024-03-31',data:{variableExpenses:[row('2024-03-29',500),row('2024-03-31',200)]},previousData:{variableExpenses:[row('2024-02-29',400)]}});
assert.equal(short.comparison.throughDay,29);assert.equal(short.comparison.current,500);assert.equal(short.forecast,700);
const previousYear=buildSharedSpendingInsight({month:'2026-01',today:'2026-12-19',data:{variableExpenses:[row('2026-01-01',10)]},previousData:{variableExpenses:[row('2025-12-30',20)]}});
assert.equal(previousYear.comparison.previousMonth,'2025-12');assert.equal(previousYear.comparison.difference,-10);
const rptMaster={...master,savings:[{total:500,tocchan:250,sae:250}]};
const records={'2026-10':{variableExpenses:[row('2026-10-01',100)],_masterSnapshot:{savings:[{total:200,tocchan:100,sae:100}]}},'2026-11':prev,'2026-12':cur,'2027-01':{variableExpenses:[row('2027-01-01',12345)]}};
const copy=JSON.stringify({records,rptMaster});
const annual=buildSharedYearReport({year:'2026',currentMonth:'2026-12',records,master:rptMaster});
assert.equal(annual.months.length,3);assert.equal(annual.missing.length,9);assert.equal(annual.savingsSum,700);assert.equal(annual.savingsKnown,2);
assert.equal(annual.months[1].savings,null);assert.equal(annual.variableSum,5199);assert.equal(annual.specialSum,700);
assert.equal(buildSharedYearReport({year:'2027',currentMonth:'2026-12',records,master:rptMaster}).months.length,0);
assert.equal(JSON.stringify({records,rptMaster}),copy);
assert(html.includes('buildSharedYearReport({year:propMonth.slice(0,4),currentMonth:eN(),records,master:propMaster})'));
assert(html.includes('data:records[propMonth],previousData:records[prevKey]'));
assert(html.includes('allMonthsData:tkReportRecords,reportLoading:J'));
assert(html.includes('if(re&&Array.isArray(re.variableExpenses))records[ne]=re'));
console.log('PASS: local reports: equal-day comparisons, leap month, missing vs zero, income/special/discount, forecast, annual snapshot savings and future exclusion');
// Render the actual bundled view's read-only card into JSX nodes; no Firebase.
const cardStart=html.indexOf('function TkSpendingInsight('),cardEnd=html.indexOf('function Ode(',cardStart);
assert(cardStart>=0&&cardEnd>cardStart);
const renderCtx=vm.createContext({insight:report,A:{Fragment:'fragment'},h:{t1:'white',t2:'gray',t3:'gray'},_e:x=>x,se:v=>'¥'+v,u:{jsx:(tag,props)=>({tag,props}),jsxs:(tag,props)=>({tag,props})}});
vm.runInContext(html.slice(cardStart,cardEnd),renderCtx);
const card=vm.runInContext('JSON.stringify(TkSpendingInsight({insight,loading:false,budgets:{food:10000}}))',renderCtx);
assert(card.includes('¥2937')&&card.includes('¥1400')&&card.includes('¥10000')&&card.includes('+¥400'));
assert(vm.runInContext('JSON.stringify(TkSpendingInsight({insight:null,loading:false}))',renderCtx).includes('集計できません'));
console.log('PASS: actual bundled insight card displays estimate, comparable amount, budget reference and unavailable state');
