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

// Settlement basis must describe the exact existing balance and inter-person claims.
const {buildSettlementBasis}=await load('finance-core.mjs');
const splitRow=(name,method,tocchan,sae,extra={})=>({name,method,tocchan,sae,total:tocchan+sae,date:'2026-11-12',...extra});
const settlementMaster={advanceTransfer:500,fixedExpenses:[{id:'rent',total:200,tocchan:100,sae:100}],subscriptions:[{id:'sub',total:40,tocchan:20,sae:20}],savings:[{name:'積立',total:200,tocchan:100,sae:100}]};
const settlementData={
 _masterSnapshot:{...settlementMaster,advanceTransfer:0,savings:[{name:'積立',total:100,tocchan:40,sae:60}]},
 fixedOverrides:{rent:{total:300,tocchan:120,sae:180}},
 variableExpenses:[
  splitRow('共同','共同口座（住信SBI）',70,30),
  splitRow('個人T','とっくん',20,80),
  splitRow('個人S','さえさん',50,50),
  splitRow('精算済','とっくん',0,99,{settled:true}),
  splitRow('貯蓄口座','積立（貯蓄口座）',100,200),
  splitRow('収入','共同口座（住信SBI）',-10,-20,{isIncome:true}),
  splitRow('値引き','とっくん',-3,-7),
  splitRow('例外','不明',8,12),
  splitRow('共同精算済','共同口座（住信SBI）',4,6,{settled:true}),
  splitRow('曖昧','とっくん・さえさん',3,5)
 ]
};
const beforeBasis=JSON.stringify({settlementMaster,settlementData});
const settlementTotals=calculateHouseholdTotals(settlementMaster,settlementData);
const basis=buildSettlementBasis(settlementMaster,settlementData,settlementTotals);
assert.equal(basis.valid,true);assert.equal(basis.source,'snapshot');assert.equal(basis.snapshotIncomplete,false);
assert.deepEqual(basis.people.map(p=>[p.fixed,p.subs,p.variable,p.saving,p.advance,p.balance]),[[120,20,72,40,0,252],[180,20,28,60,0,288]]);
assert.equal(basis.paidT,78);assert.equal(basis.paidS,53);assert.equal(basis.interPerson,25);
assert.deepEqual(basis.tocchanClaims.map(r=>r.amount),[80,-7,5]);assert.deepEqual(basis.saeClaims.map(r=>r.amount),[50,3]);
assert.equal(basis.savingsPaidCount,1);assert.equal(basis.settledPersonalCount,1);assert.equal(basis.unknownSharedCount,1);assert.equal(basis.ambiguousCount,1);assert.equal(basis.sharedWithSettledCount,1);
const liveBasis=buildSettlementBasis(settlementMaster,settlementData,calculateHouseholdTotals(settlementMaster,settlementData,true),true);
assert.equal(liveBasis.source,'live');assert.deepEqual(liveBasis.people.map(p=>p.balance),[-188,-172]);
assert.equal(buildSettlementBasis(settlementMaster,settlementData,{...settlementTotals,tocchanBalance:253}).valid,false);
assert.equal(buildSettlementBasis(settlementMaster,settlementData,{...settlementTotals,interPerson:26}).valid,false);
assert.equal(buildSettlementBasis(settlementMaster,{variableExpenses:[{total:10}]},settlementTotals).valid,false);
const noTransfers={variableExpenses:[],_masterSnapshot:{fixedExpenses:[],subscriptions:[],savings:[],advanceTransfer:0}};
assert.deepEqual(buildSettlementBasis(master,noTransfers,calculateHouseholdTotals(master,noTransfers)).people.map(p=>p.balance),[0,0]);
assert.equal(buildSettlementBasis(master,{variableExpenses:[]},calculateHouseholdTotals(master,{variableExpenses:[]})).source,'fallback');
assert.equal(JSON.stringify({settlementMaster,settlementData}),beforeBasis);
// Real rendered component expanded, including signed discounts, exclusions and source.
const basisStart=html.indexOf('function TkSettlementBasis('),basisEnd=html.indexOf('function Ode(',basisStart);
assert(basisStart>=0&&basisEnd>basisStart);
const basisCtx=vm.createContext({basis,A:{Fragment:'fragment',useState:()=>[true,()=>{}]},h:{t1:'white',t2:'gray',t3:'gray',bg2:'black',glassBorder:'gray',warning:'orange'},se:v=>'¥'+v,u:{jsx:(tag,props)=>({tag,props}),jsxs:(tag,props)=>({tag,props})}});
vm.runInContext(html.slice(basisStart,basisEnd),basisCtx);
const basisTree=vm.runInContext('JSON.stringify(TkSettlementBasis({basis,recorded:true}))',basisCtx);
for(const value of ['共同口座必要額','¥252','¥288','¥25','¥-7','貯蓄口座払い','保存済み月次設定','振込設定','要確認'])assert(basisTree.includes(value),value);
assert(vm.runInContext('JSON.stringify(TkSettlementBasis({basis:{valid:false},recorded:true}))',basisCtx).includes('照合できません'));
assert(html.includes('selectedMonthKnown?buildSettlementBasis(propMaster,propMonthData,t,propMonth===eN()):null'));
assert(html.includes('選択月の読み込み後に精算額・振込指示を表示します。'));
console.log('PASS: settlement explanation agrees with existing totals, zero advance, overrides, snapshot/live, both payment routes, exclusions, negative/settled/ambiguous and bundled display');

// Recurring-cost analysis uses the same fixed/subscription amounts as household
// totals, but historical settings are never silently replaced by live settings.
const {buildFixedCostReport}=await load('finance-core.mjs');
const fixedMaster={fixedExpenses:[{id:'rent',name:'家賃',total:1000},{id:'new',name:'新設',total:200}],subscriptions:[{id:'sub',name:'契約',total:100}],savings:[{total:9876}]};
const fixedRecords={'2026-11':{_masterSnapshot:{fixedExpenses:[{id:'rent',name:'家賃',total:900},{id:'ended',name:'終了',total:50}],subscriptions:[{id:'sub',name:'契約',total:100}]},fixedOverrides:{rent:{total:950}}},'2026-12':{fixedOverrides:{rent:{total:1050},sub:{total:0}}}};
const fixedArgs={master:fixedMaster,records:fixedRecords,month:'2026-12',currentMonth:'2026-12',selectedMonthKnown:true};
const fixedBefore=JSON.stringify(fixedArgs),fixedReport=buildFixedCostReport(fixedArgs);
assert.equal(fixedReport.current.total,1250);assert.equal(fixedReport.current.annualized,15000);assert.equal(fixedReport.previous.total,1100);assert.equal(fixedReport.delta,150);
assert.deepEqual(fixedReport.changes.map(r=>[r.id,r.status,r.delta]),[['new','added',200],['rent','changed',100],['sub','changed',-100],['ended','removed',-50]]);
const actualFixed=calculateHouseholdTotals(fixedMaster,{...fixedRecords['2026-12'],variableExpenses:[]},true);
assert.equal(fixedReport.current.total,actualFixed.fixed.total+actualFixed.subs.total);
assert.equal(buildFixedCostReport({...fixedArgs,selectedMonthKnown:false}),null);
assert.equal(buildFixedCostReport({...fixedArgs,records:{}}).current.source,'live_unsaved');
assert.equal(buildFixedCostReport({...fixedArgs,month:'2026-11'}).current.source,'snapshot');
assert.equal(buildFixedCostReport({...fixedArgs,month:'2026-10'}),null);
assert.equal(buildFixedCostReport({...fixedArgs,month:'2027-01'}),null);
assert.equal(buildFixedCostReport({...fixedArgs,records:{'2026-11':{_masterSnapshot:{fixedExpenses:[]}}}}).previous,null);
assert.equal(buildFixedCostReport({...fixedArgs,master:{fixedExpenses:[],subscriptions:[]}}).current.total,0);
assert.equal(buildFixedCostReport({...fixedArgs,master:{fixedExpenses:[{id:'a',total:1},{id:'a',total:2}],subscriptions:[]}}),null);
assert.equal(buildFixedCostReport({...fixedArgs,records:{'2026-12':{fixedOverrides:{rent:{total:'100'}}}}}),null);
assert.equal(JSON.stringify(fixedArgs),fixedBefore);
renderCtx.fixedReport=fixedReport;
const fixedTree=vm.runInContext('JSON.stringify(TkFixedCostReport({report:fixedReport,loading:false}))',renderCtx);
for(const t of ['固定費・サブスク分析','¥1250','¥1100','+¥150','¥15000','年間換算','実際の引落額ではありません','終了','変更 4件'])assert(fixedTree.includes(t),t);
assert(vm.runInContext('JSON.stringify(TkFixedCostReport({report:null,loading:false}))',renderCtx).includes('集計できません'));
assert(html.includes('u.jsx(TkFixedCostReport,{report:fixedReport,loading:reportLoading})'));
console.log('PASS: recurring-cost report: overrides, historic snapshots, new/ended, missing/zero, invalid data, exact existing total, bundled display');
