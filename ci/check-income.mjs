import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const file=process.argv[2]||'index.html';
const s=fs.readFileSync(file,'utf8');
const {tkIncomeMonthLabel}=await import(pathToFileURL(path.resolve(path.dirname(file),'export-calendar.mjs')).href);
const a=s.indexOf('calcAnnualIncome=async()=>'),b=s.indexOf(',p=(propMonthData==null?',a);
assert(a>=0&&b>a,'Annual income function anchor changed; review test');
const fn=s.slice(a+'calcAnnualIncome='.length,b);
const data={};
function set(month,person,g,bonus,n=g/2,nb=bonus/2){data['personal_'+month+'_'+person]={value:JSON.stringify({grossIncome:g,grossBonus:bonus,income:n,bonus:nb})}}
set('2026-01','tocchan',900000,10000);set('2026-02','tocchan',100000,0);set('2026-07','tocchan',200000,400000);set('2026-12','tocchan',300000,500000);set('2027-01','tocchan',600000,700000);set('2026-02','sae',120000,0);set('2026-12','sae',0,0,50000,80000);
async function run({db=true,online=true,fail=false,custom}={}){
 let result,error,loading,keys=[];
 let ctx={incomeYear:2026,navigator:{onLine:online},Y$:()=>db?{}:null,Dt:async k=>{keys.push(k);if(fail)throw Error('network');return custom?custom(k):data[k]??null;},setIncomeLoading:v=>loading=v,setIncomeResult:v=>result=v,setIncomeError:v=>error=v,console:{error(){}}};
 await vm.runInNewContext('('+fn+')()',ctx);assert.equal(loading,false);return {result,error,keys};
}
let t=await run();assert.equal(t.result.tGross,1200000);assert.equal(t.result.tBonus,910000);assert.equal(t.result.tocchan,2110000);assert.equal(t.result.tocchanNet,1055000);assert.equal(t.result.sGross,120000);assert.equal(t.result.sBonusMissing,1);assert.equal(t.result.tSalaryMonths,4);assert.equal(t.keys.length,26);assert.equal(t.result.year,2026);
for(const options of [{db:false},{online:false},{fail:true},{custom:()=>({offline:true,value:'{}'})},{custom:()=>({value:'bad'})},{custom:()=>({value:'{"grossIncome":"foo"}'})}]){const r=await run(options);assert.equal(r.result,null);assert(r.error);}
const r=await run({custom:()=>null});assert.equal(r.result.tocchan,0);assert.equal(r.result.tSalaryMonths,0);
assert.equal(tkIncomeMonthLabel('2027-01',-1),'2026年12月');
console.log('PASS: annual income, year boundaries, gross/net, missing data, connection errors, label');
