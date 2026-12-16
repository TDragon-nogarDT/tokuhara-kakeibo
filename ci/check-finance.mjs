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
