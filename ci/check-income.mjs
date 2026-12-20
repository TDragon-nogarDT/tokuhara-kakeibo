import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const file=process.argv[2]||'index.html';
const s=fs.readFileSync(file,'utf8');
const {tkIncomeMonthLabel}=await import(pathToFileURL(path.resolve(path.dirname(file),'export-calendar.mjs')).href);
const {describeIncomePair,buildIncomeDeductionReport,reconcileIncomeDeductions}=await import(pathToFileURL(path.resolve(path.dirname(file),'finance-core.mjs')).href);
const a=s.indexOf('calcAnnualIncome=async()=>'),b=s.indexOf(',p=(propMonthData==null?',a);
assert(a>=0&&b>a,'Annual income function anchor changed; review test');
const fn=s.slice(a+'calcAnnualIncome='.length,b);
const data={};
function set(month,person,g,bonus,n=g/2,nb=bonus/2){data['personal_'+month+'_'+person]={value:JSON.stringify({grossIncome:g,grossBonus:bonus,income:n,bonus:nb})}}
set('2026-01','tocchan',900000,10000);set('2026-02','tocchan',100000,0);set('2026-07','tocchan',200000,400000);set('2026-12','tocchan',300000,500000);set('2027-01','tocchan',600000,700000);set('2026-02','sae',120000,0);set('2026-12','sae',0,0,50000,80000);
async function run({db=true,online=true,fail=false,custom,sessionChange=false,currentMonth='2026-12'}={}){
 let result,error,loading,keys=[];
 let ctx={incomeYear:2026,navigator:{onLine:online},Y$:()=>db?{}:null,eN:()=>currentMonth,buildIncomeDeductionReport,tkRequireReadSession:expected=>{if(expected&&sessionChange)throw Error('auth changed');return 'uid';},Dt:async k=>{keys.push(k);if(fail)throw Error('network');return custom?custom(k):data[k]??null;},setIncomeLoading:v=>loading=v,setIncomeResult:v=>result=v,setIncomeError:v=>error=v,console:{error(){}}};
 await vm.runInNewContext('('+fn+')()',ctx);assert.equal(loading,false);return {result,error,keys};
}
let t=await run();assert.equal(t.result.tGross,1200000);assert.equal(t.result.tBonus,910000);assert.equal(t.result.tocchan,2110000);assert.equal(t.result.tocchanNet,1055000);assert.equal(t.result.sGross,120000);assert.equal(t.result.sBonusMissing,1);assert.equal(t.result.tSalaryMonths,4);assert.equal(t.keys.length,26);assert.equal(t.result.year,2026);
for(const options of [{db:false},{online:false},{fail:true},{sessionChange:true},{custom:()=>({offline:true,value:'{}'})},{custom:()=>({value:'bad'})},{custom:()=>({value:'{"grossIncome":"foo"}'})}]){const r=await run(options);assert.equal(r.result,null);assert(r.error);}
const r=await run({custom:()=>null});assert.equal(r.result.tocchan,0);assert.equal(r.result.tSalaryMonths,0);
assert.equal(tkIncomeMonthLabel('2027-01',-1),'2026年12月');
console.log('PASS: annual income, year boundaries, gross/net, missing data, connection errors, label');

// Aggregate differences only for paired valid payment entries; never subtract
// gross and net across different coverage or infer a zero default as paid.
const deduction=t.result.deductionReport,tc=deduction.people[0],sa=deduction.people[1];
assert.equal(tc.salary.counts.paired,4);assert.equal(tc.bonus.counts.paired,3);
assert.equal(tc.total.gross,2110000);assert.equal(tc.total.net,1055000);assert.equal(tc.total.difference,1055000);assert.equal(tc.total.rate,50);
assert.equal(sa.total.gross,120000);assert.equal(sa.total.net,60000);assert.equal(sa.total.difference,60000);
assert.equal(sa.salary.counts.gross_missing,1);assert.equal(sa.bonus.counts.gross_missing,1);
assert.equal(deduction.household.counts.paired,8);assert.equal(deduction.household.difference,1115000);
assert.equal(tc.rows.find(r=>r.kind==='salary'&&r.payMonth==='2026-12').sourceMonth,'2027-01');
assert.equal(tc.rows.find(r=>r.kind==='bonus'&&r.payMonth==='2026-01').sourceMonth,'2026-01');
assert.equal(r.result.deductionReport.household.difference,null);
assert.equal(r.result.deductionReport.household.counts.missing_record,48);
const partial=await run({currentMonth:'2026-06'});
assert.equal(partial.result.tocchan,2110000); // legacy total remains intact.
assert.equal(partial.result.deductionReport.people[0].salary.counts.paired,2);
assert.equal(partial.result.deductionReport.people[0].bonus.counts.paired,1);
assert.equal(partial.result.deductionReport.household.counts.future,24);
assert.equal(partial.result.deductionReport.people[0].total.gross,310000);
const fixture=Array(26).fill(null);fixture[0]={grossBonus:10000,bonus:10000};fixture[2]={grossIncome:20000,income:0,grossBonus:0,bonus:0};fixture[4]={grossIncome:20000,income:25000};fixture[6]={grossIncome:0,income:50000};fixture[8]={grossIncome:20000,income:10000};fixture[10]={grossIncome:20000};fixture[12]={grossIncome:-1,income:100};fixture[14]={grossIncome:'15000',income:'10000'};
const inputBefore=JSON.stringify(fixture);
const edge=buildIncomeDeductionReport({year:2026,currentMonth:'2026-12',records:fixture}).people[0];
assert.equal(edge.salary.counts.net_missing,2);assert.equal(edge.salary.counts.inconsistent,2);
assert.equal(edge.salary.counts.gross_missing,1);assert.equal(edge.salary.counts.paired,2);
assert.equal(edge.bonus.counts.paired,1);assert.equal(edge.bonus.difference,0);
assert.equal(edge.total.difference,15000);assert.equal(JSON.stringify(fixture),inputBefore);
for(const [g,n,status] of [[0,0,'zero_or_unknown'],[100,0,'net_missing'],[0,100,'gross_missing'],[-1,10,'inconsistent'],[10,11,'inconsistent'],[10,10,'paired'],['abc',10,'inconsistent'],[true,1,'inconsistent'],[null,0,'zero_or_unknown']])assert.equal(describeIncomePair(g,n).status,status);
const inputs={incomeTax:'5000',residentTax:'2000',social:'10000',other:'0',adjustments:'2000'};
assert.deepEqual(reconcileIncomeDeductions(edge.total,inputs),{difference:15000,listed:15000,residual:0,amounts:{incomeTax:5000,residentTax:2000,social:10000,other:0,adjustments:2000}});
assert.equal(reconcileIncomeDeductions(edge.total,{...inputs,other:'100'}).residual,-100);
assert.throws(()=>reconcileIncomeDeductions(edge.total,{...inputs,social:''}));
assert.throws(()=>reconcileIncomeDeductions(edge.total,{...inputs,social:'-1'}));
assert.throws(()=>reconcileIncomeDeductions(r.result.deductionReport.household,inputs));
console.log('PASS: payment-year paired income, missing/zero/negative/contradictory entries, future months, weighted differences and actual deduction reconciliation');

// Execute the actual bundled report handlers without accessing accounts.
let cursor=0,state=[];
const A={Fragment:'fragment',useState(init){const i=cursor++;if(!(i in state))state[i]=typeof init==='function'?init():init;return[state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v}]}};
const jsx=(tag,props)=>({tag,props});
const ctx=vm.createContext({A,u:{jsx,jsxs:jsx},h:{},se:v=>'¥'+v,describeIncomePair,reconcileIncomeDeductions,report:deduction});
const start=s.indexOf('function tkIncomePairLabel('),end=s.indexOf('function TkLifePlan(',start);
assert(start>=0&&end>start);vm.runInContext(s.slice(start,end),ctx);
assert.equal(vm.runInContext('tkIncomePairLabel(100,0)',ctx),'未確認');
assert.equal(vm.runInContext('tkIncomePairLabel(100,120)',ctx),'要確認');
assert.equal(vm.runInContext('tkIncomePairLabel(100,100)',ctx),'¥0');
const flatten=x=>Array.isArray(x)?x.flatMap(flatten):x&&typeof x==='object'&&x.tag?[x,...flatten(x.props.children)]:[];
const render=()=>{cursor=0;return flatten(vm.runInContext('TkIncomeDeductionAnalysis({report})',ctx))};
const serialized=()=>JSON.stringify(render());const button=()=>render().find(x=>x.tag==='button'&&x.props.children==='明細の内訳を照合する');
assert(serialized().includes('¥1115000'));assert(serialized().includes('2027-01'));assert(serialized().includes('0円／未入力'));
render().find(x=>x.tag==='select').props.onChange({target:{value:'tocchan'}});
assert.equal(button().props.disabled,true);
for(const [i,value] of ['100000','50000','800000','105000','0'].entries())render().filter(x=>x.tag==='input'&&x.props.type==='text')[i].props.onChange({target:{value}});
render().find(x=>x.tag==='input'&&x.props.type==='checkbox').props.onChange({target:{checked:true}});
assert.equal(button().props.disabled,false);button().props.onClick();
assert(serialized().includes('入力額は一致しています'));
render().filter(x=>x.tag==='input'&&x.props.type==='text')[0].props.onChange({target:{value:'100001'}});
assert.equal(button().props.disabled,true);assert(!serialized().includes('入力額は一致しています'));
render().find(x=>x.tag==='input'&&x.props.type==='checkbox').props.onChange({target:{checked:true}});button().props.onClick();
assert(serialized().includes('差が残っています'));
render().find(x=>x.tag==='select').props.onChange({target:{value:'sae'}});
assert(!serialized().includes('差が残っています'));
assert(s.includes('u.jsx(TkIncomeDeductionAnalysis,{report:incomeResult.deductionReport},incomeResult.year)'));
console.log('PASS: actual income analysis UI, monthly safe difference, explicit reconciliation consent, match/mismatch, reset');
