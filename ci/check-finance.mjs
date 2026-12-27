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

// Explicit, local-only mortgage and household cash-flow scenarios.
const {buildLifePlan,buildFixedMortgage}=await load('finance-core.mjs');
const near=(a,b)=>assert(Math.abs(a-b)<0.001,`${a} != ${b}`);
const lp={startMonth:'2026-12',years:'1',purchaseMonth:'2027-03',cash:'2000000',income:'400000',living:'200000',rent:'80000',price:'1200000',down:'200000',fees:'100000',ownerCosts:'20000',rate:'0',loanYears:'1',ownerIncomeEnabled:true,ownerIncome:'350000',extra:{enabled:true,amount:10000,startMonth:'2027-01',months:2},reduction:{enabled:true,amount:50000,startMonth:'2027-04',months:2},events:[{id:'a',date:'2027-05-10',amount:100000}]};
const lpCopy=JSON.stringify(lp),plan=buildLifePlan(lp);
assert.equal(plan.endMonth,'2027-11');assert.equal(plan.months,12);
near(plan.monthlyPayment,1000000/12);near(plan.rent.endCash,3220000);near(plan.buy.endCash,2260000);
near(plan.buy.housing,1470000);near(plan.buy.remainingDebt,250000);near(plan.buy.paidPrincipal,750000);
near(plan.buy.purchaseCashBefore,2340000);near(plan.buy.purchaseCashAfter,2040000);near(plan.buy.minCash,1980000);
near(plan.rent.eventTotal,100000);near(plan.buy.eventTotal,100000);
assert(plan.stress.endCash<plan.buy.endCash);assert(plan.stressMonthlyPayment>plan.monthlyPayment);
assert.equal(plan.stressRate,1);assert.equal(plan.buy.annual[0].month,'2027-11');
assert.equal(JSON.stringify(lp),lpCopy);
const cashBuy=buildLifePlan({...lp,purchaseMonth:'2026-12',down:1200000,cash:1000000,rate:'',loanYears:''});
assert.equal(cashBuy.principal,0);assert.equal(cashBuy.stress,null);assert.equal(cashBuy.monthlyPayment,0);
assert.equal(cashBuy.buy.firstDeficit,'2026-12');assert.equal(cashBuy.buy.purchaseCashAfter,-300000);
const complete=buildLifePlan({...lp,purchaseMonth:'2026-12',years:2,extra:{enabled:false},reduction:{enabled:false},events:[]});
near(complete.buy.remainingDebt,0);near(complete.buy.paidPrincipal,1000000);
near(complete.buy.housing,300000+1000000+24*20000);
const fixedLoan=buildFixedMortgage(30000000,1.5,420);
near(fixedLoan.monthly,91855.3319113479);near(fixedLoan.totalInterest,8579239.402766097);
for(const principal of [0,1,1000000,30000000,1000000000])for(const rate of [0,.0001,1.5,5,20])for(const months of [12,120,420,600]){
 const loan=buildFixedMortgage(principal,rate,months);
 near(loan.rows.reduce((sum,r)=>sum+r.principal,0),principal);
 assert.equal(loan.rows.at(-1).balance,0);assert(loan.rows.every(r=>r.payment>=0&&r.principal>=0&&r.interest>=0&&r.balance>=0));
 near(loan.rows.reduce((sum,r)=>sum+r.payment,0),principal+loan.totalInterest);
}
for(const bad of [{cash:''},{fees:''},{down:1200001},{rate:'-1'},{rate:'NaN'},{loanYears:'0'},{years:'0'},{purchaseMonth:'2027-12'},{purchaseMonth:'2026-11'},{ownerIncome:''},{reduction:{enabled:true,amount:350001,startMonth:'2027-04',months:2}},{extra:{enabled:true,amount:1,startMonth:'2028-01',months:1}},{events:[{id:'a',date:'2027-02-29',amount:1}]},{events:[{id:'a',date:'2027-12-01',amount:1}]},{events:[lp.events[0],lp.events[0]]}])assert.throws(()=>buildLifePlan({...lp,...bad}),undefined,JSON.stringify(bad));
near(buildLifePlan({...lp,ownerIncomeEnabled:false,ownerIncome:''}).buy.endCash,2710000);
console.log('PASS: life-plan cash-flow scenarios, zero-rate, fixed-rate, cash purchase, delayed purchase, income/childcare/events, payoff, deficit, stress and invalid inputs');

// Actual bundled component, exercise input handlers and stale output clearing.
let lifeCursor=0;const lifeState=[];
const lifeA={useState(init){const i=lifeCursor++;if(!(i in lifeState))lifeState[i]=typeof init==='function'?init():init;return[lifeState[i],v=>{lifeState[i]=typeof v==='function'?v(lifeState[i]):v}]}};
const lifeJsx=(tag,props)=>({tag,props});
const event={id:'e',name:'試験イベント',targetDate:'2027-04-01',targetAmount:50000};
const lifeCtx=vm.createContext({A:lifeA,u:{jsx:lifeJsx,jsxs:lifeJsx},h:{},_e:x=>x,se:v=>'¥'+v,jt:()=>'',eN:()=>lp.startMonth,buildLifePlan,events:[event]});
const lifeStart=html.indexOf('function TkLifePlan('),lifeEnd=html.indexOf('const TkAnnualTaxStore=',lifeStart);
assert(lifeStart>=0&&lifeEnd>lifeStart);
vm.runInContext(html.slice(lifeStart,lifeEnd),lifeCtx);
const lifeFlatten=x=>Array.isArray(x)?x.flatMap(lifeFlatten):x&&typeof x==='object'&&x.tag?[x,...lifeFlatten(x.props.children)]:[];
const lifeRender=()=>{lifeCursor=0;return lifeFlatten(vm.runInContext('TkLifePlan({events})',lifeCtx))};
const lifeText=()=>JSON.stringify(lifeRender());
const clickPlan=()=>lifeRender().find(x=>x.tag==='button'&&x.props.children==='条件を比較する').props.onClick();
clickPlan();assert(lifeText().includes('年月を指定してください'));
const setLife=(prefix,value,check=false)=>{
 const label=lifeRender().find(x=>x.tag==='label'&&typeof x.props.children?.[0]==='string'&&x.props.children[0].startsWith(prefix));
 const control=check?lifeRender().find(x=>x.tag==='label'&&x.props.children?.[1]===prefix)?.props.children[0]:label?.props.children[1];
 assert(control?.tag==='input',prefix);
 control.props.onChange({target:{value,checked:value}});
};
for(const [label,value] of [['試算期間','1'],['現在の利用可能現金','2000000'],['月の世帯手取り収入','400000'],['住宅費を除く','200000'],['現在の月額住居費','80000'],['購入予定月','2027-03'],['物件価格','1200000'],['頭金','200000'],['購入時の諸費用','100000'],['購入後の月間維持費','20000'],['借入年利','0'],['借入期間','1']])setLife(label,value);
setLife('住宅購入後は手取りが変わる（住宅補助の変更等）',true,true);
setLife('購入後の月の世帯手取り収入','350000');
setLife('試験イベント 2027-04-01 ¥50000',true,true);
clickPlan();
let lifeTree=lifeText();
for(const value of ['住宅ローンの参考値','賃貸継続','住宅購入','¥83333','¥250000','金利が1ポイント高い場合','¥50000','年ごとの現金残高比較'])assert(lifeTree.includes(value),value);
setLife('物件価格','1300000');assert(!lifeText().includes('期間終了時の現金残高'));
assert(html.includes('d==="lifeplan"&&u.jsx(TkLifePlan,{events:propLifeEvents||[]})'));
console.log('PASS: actual life-plan UI handlers, missing-value error, explicit assumptions, selected life event, calculation, invalidation on edit');

// Local query: deliberately limited grammar, read-only registered entries.
const {queryHouseholdReport}=await load('finance-core.mjs');
const qcategories=[{id:'food',label:'食費'},{id:'daily',label:'日用品'}];
const qrecords={
 '2026-11':{variableExpenses:[
 {name:'スーパーA',date:'2026-11-01',total:1000,category:'food'},
 {name:'スーパーA 返金',date:'2026-11-02',total:-100,category:'food'},
 {name:'収入',date:'2026-11-03',total:9000,category:'food',isIncome:true},
 {name:'家電',date:'2026-11-04',total:3000,category:'daily',special:true}],
 _masterSnapshot:{fixedExpenses:[{id:'f',total:100}],subscriptions:[{id:'s',total:200}]},fixedOverrides:{f:{total:150}}},
 '2026-12':{variableExpenses:[]},
 '2026-10':{variableExpenses:[{date:'2026-11-01',total:1000}]}
};
const qargs={currentMonth:'2026-12',records:qrecords,categories:qcategories,master:{fixedExpenses:[{id:'f',total:500}],subscriptions:[]},selectedMonth:'2026-12',selectedMonthKnown:true};
const qask=(question,extra={})=>queryHouseholdReport({...qargs,...extra,question});
const qsnap=JSON.stringify(qargs);
assert.equal(qask('先月の食費はいくら？').total,900);
assert.equal(qask('２０２６年１１月の食費の件数').count,2);
assert.equal(qask('先月の「スーパー」の支出はいくら？').total,900);
assert.equal(qask('先月の通常支出はいくら').total,900);
assert.equal(qask('先月の特別支出はいくら').total,3000);
assert.equal(qask('先月の支出件数').count,3);
assert.equal(qask('今月の共同変動費はいくら？').total,0);
assert.equal(qask('2026-10の共同変動費の合計').total,null);
assert.equal(qask('選択月の共同変動費はいくら？').total,0);
assert.equal(qask('先月の固定費・サブスクはいくら？').total,350);
assert.equal(qask('今月の固定費はいくら？').total,500);
assert.equal(qask('今月の固定費はいくら？',{records:{},selectedMonthKnown:false}).total,null);
const qyear=qask('今年のカテゴリ別合計');
assert.equal(qyear.total,3900);assert.equal(qyear.observed.length,2);assert.equal(qyear.missing.length,10);
assert.deepEqual(qyear.breakdown,[{label:'日用品',total:3000},{label:'食費',total:900}]);
assert.deepEqual(qask('今年の高額支出').top.map(r=>r.total),[3000,1000]);
assert.deepEqual(qask('先月の共同変動費はいくら',{currentMonth:'2027-01'}).months,['2026-12']);
for(const invalid of ['今月の共同支出はいくら','今月の個人費はいくら','2027年の支出合計','2026年13月の食費合計','今月の食費と外食はいくら','今月の固定費の件数','何を節約すればよい？'])assert(qask(invalid).error,invalid);
assert.equal(JSON.stringify(qargs),qsnap);
let queryCursor=0;const queryState=[];
const queryCtx=vm.createContext({A:{useState(init){const i=queryCursor++;if(!(i in queryState))queryState[i]=init;return[queryState[i],v=>{queryState[i]=v}]}},u:{jsx:lifeJsx,jsxs:lifeJsx},h:{},_e:x=>x,jt:()=>'',se:v=>'¥'+v,eN:()=>qargs.currentMonth,hn:qcategories,reportCategories:qcategories,queryHouseholdReport,qargs});
vm.runInContext(html.slice(html.indexOf('function TkLocalQuery('),html.indexOf('function Ode(')),queryCtx);
const qrender=()=>{queryCursor=0;return lifeFlatten(vm.runInContext('TkLocalQuery(qargs)',queryCtx))};
const qtext=()=>JSON.stringify(qrender());
qrender().find(r=>r.tag==='input').props.onChange({target:{value:'先月の食費はいくら？'}});
qrender().find(r=>r.tag==='form').props.onSubmit({preventDefault(){}});
assert(qtext().includes('¥900'));assert(qtext().includes('共同変動費・食費'));
qrender().find(r=>r.tag==='input').props.onChange({target:{value:'今年のカテゴリ別合計'}});
assert(!qtext().includes('¥900'));
qrender().find(r=>r.tag==='form').props.onSubmit({preventDefault(){}});
assert(qtext().includes('¥3900'));assert(qtext().includes('未取得・不正月'));
queryCtx.qargs.loading=true;assert(!qtext().includes('¥3900'));assert(qtext().includes('データ取得中'));
assert(html.includes('viewMode==="query"?u.jsx(TkLocalQuery,{records,loading:reportLoading,master:propMaster,selectedMonth:propMonth,selectedMonthKnown})'));
console.log('PASS: local query grammar, coverage, fixed settings, income/negative amounts, no mutations, actual form and stale result handling');

// Mixed receipts: category splits are read-only and preserve the ledger total and shares.
const {expenseCategoryParts}=await load('finance-core.mjs');
const mixed={id:'mixed',date:'2026-12-02',category:'food',name:'架空店舗',total:1000,tocchan:400,sae:600,items:[
 {category:'food',total:350,tocchan:100,sae:250},
 {category:'daily',total:700,tocchan:300,sae:400},
 {category:'food',total:-50,tocchan:0,sae:-50}]};
const insurance={id:'insurance',date:mixed.date,total:1000,tocchan:500,sae:500,category:'insurance'};
const bad={...mixed,id:'bad',total:1100,tocchan:500,items:mixed.items};
const unknown={id:'old',date:mixed.date,total:100,tocchan:50,sae:50,category:'__proto__'};
const mixedMonth={variableExpenses:[mixed,insurance,bad,unknown]};
const saved=JSON.stringify(mixedMonth);
const parts=expenseCategoryParts(mixed);
assert.equal(parts.length,3);
const mixedTotals=calculateHouseholdTotals(master,mixedMonth);
assert.deepEqual(mixedTotals.catTotals.food,{total:300,tocchan:100,sae:200});
assert.deepEqual(mixedTotals.catTotals.daily,{total:700,tocchan:300,sae:400});
assert.deepEqual(mixedTotals.catTotals.insurance,{total:1000,tocchan:500,sae:500});
assert.deepEqual(mixedTotals.catTotals.unclassified,{total:1200,tocchan:550,sae:650});
for(const k of ['total','tocchan','sae'])assert.equal(Object.values(mixedTotals.catTotals).reduce((n,r)=>n+r[k],0),mixedTotals.variable[k]);
const catRecords={'2026-12':mixedMonth};
const catAnnual=buildSharedYearReport({year:'2026',currentMonth:'2026-12',records:catRecords,master});
assert.equal(catAnnual.catTotals.food,300);assert.equal(catAnnual.catTotals.daily,700);assert.equal(catAnnual.catTotals.insurance,1000);assert.equal(catAnnual.catTotals.unclassified,1200);
assert.equal(Object.values(catAnnual.catTotals).reduce((a,b)=>a+b,0),catAnnual.variableSum);
const catAsk=question=>queryHouseholdReport({question,currentMonth:'2026-12',records:catRecords,categories:[...qcategories,{id:'insurance',label:'保険料'},{id:'unclassified',label:'未分類・内訳未確定'}],master});
assert.equal(catAsk('今月の日用品の合計').total,700);
assert.equal(catAsk('今月の食費の件数').count,1);
assert.equal(catAsk('今月の保険料の合計').total,1000);
assert.equal(catAsk('今月のカテゴリ別合計').total,3200);
assert.equal(catAsk('今月のカテゴリ別合計').breakdown.reduce((n,r)=>n+r.total,0),3200);
assert.equal(catAsk('今月の共同変動費の件数').count,4);
assert.equal(catAsk('今月の高額支出').top[0].total,1100);
assert.equal(JSON.stringify(mixedMonth),saved);
assert.equal(expenseCategoryParts({...mixed,items:[{category:'food',total:1000}]})[0].category,'unclassified');
assert.equal(expenseCategoryParts({...mixed,items:[{category:'food',total:1000}]},{shared:false})[0].category,'food');
assert.equal(expenseCategoryParts({...mixed,items:[{category:'food',total:1000,tocchan:500,sae:500}]})[0].category,'unclassified');
assert.deepEqual(expenseCategoryParts({category:'other',total:0}),[{category:'other',total:0,tocchan:0,sae:0}]);
assert.equal(expenseCategoryParts({category:'gift',total:-100,isIncome:true,items:[{category:'food',total:-100}]} )[0].category,'gift');
console.log('PASS: mixed receipt categories, joint/personal shares, negative amounts, malformed/unknown history, annual/query totals, receipt counts and no mutation');

const taxonomy=html.slice(html.indexOf('const hn=['),html.indexOf(';let _tkIcMode=',html.indexOf('const hn=[')));
const masterCheck=vm.runInNewContext(taxonomy+';JSON.stringify({ids:tkFormCategories.map(c=>c.id),food:tkSubOptions("food"),fun:tkSubOptions("entertainment")})');
const tax=JSON.parse(masterCheck);
assert.equal(tax.ids.length,20);assert.equal(new Set(tax.ids).size,20);
assert(tax.food.some(x=>x.id==='snacks'&&x.label==='菓子・間食'&&x.category==='food'));
assert(tax.food.some(x=>x.id==='cafe'&&x.category==='dining'));
assert(tax.fun.some(x=>x.id==='toys'&&x.label==='玩具・キャラクターグッズ'));
assert.equal(expenseCategoryParts({category:'food',total:20,items:[{category:'food',total:20,subcategory:'snacks'}]},{shared:false})[0].subcategory,'snacks');
const detailFn=html.slice(html.indexOf('function TkCategoryAnalysis('),html.indexOf('function Ode(',html.indexOf('function TkCategoryAnalysis(')));
const fakeRows=[{category:'food',total:500,items:[{category:'food',subcategory:'snacks',total:100},{category:'dining',subcategory:'cafe',total:150},{category:'entertainment',subcategory:'toys',total:250}]},{category:'food',total:30,items:[{category:'food',subcategory:'__proto__',total:30}]},{category:'food',total:-100,isIncome:true}];
const tree=vm.runInNewContext(taxonomy+';'+detailFn+';JSON.stringify(TkCategoryAnalysis({rows:fakeRows,shared:false}))',{fakeRows,expenseCategoryParts,h:{},_e:x=>x,se:v=>'JPY '+v,u:{jsx:(tag,props)=>({tag,...props}),jsxs:(tag,props)=>({tag,...props})}});
for(const word of ['菓子・間食','カフェ','玩具・キャラクターグッズ','詳細未設定','JPY 280','JPY 250'])assert(tree.includes(word),word);
assert(!tree.includes('JPY -100'));
console.log('PASS: taxonomy uniqueness, food/dining hierarchy, gacha, detail persistence and analysis safety');
