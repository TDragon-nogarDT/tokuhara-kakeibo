import assert from 'node:assert/strict';
import {incomeDraft,incomePatch,incomeSignature,reviewedIncomeRecord,pdfSupplementPlan} from './monthly-editor.mjs';
const a={income:120000,expenses:[{id:'synthetic',total:12}]};
const initial=incomeDraft(a);
assert.deepEqual(initial,{grossIncome:'',income:'120000',grossBonus:'',bonus:''});
assert.deepEqual(incomePatch(a,initial),{});
assert.deepEqual(incomePatch(a,{...initial,income:'',bonus:'0'}),{bonus:0});
assert.deepEqual(incomePatch(a,{...initial,grossIncome:'500000'}),{grossIncome:500000});
for(const v of ['-1','1e5','1.5',' 5','1,200','1000000001','１２３'])assert.throws(()=>incomePatch(a,{...initial,bonus:v}));
assert.notEqual(incomeSignature(a),incomeSignature({...a,bonus:0}));
const scope={month:'2026-12',person:'tocchan',uid:'synthetic'};
const guard={...scope,baseline:incomeSignature(a)};
assert.deepEqual(reviewedIncomeRecord(a,{bonus:0},guard,scope),{...a,bonus:0});
assert(!Object.hasOwn(reviewedIncomeRecord(a,{income:42},guard,scope),'grossIncome'));
for(const p of [{},{income:undefined},{income:Infinity},{income:-1},{income:1.2},{filename:'private'},{expenses:[]}])assert.throws(()=>reviewedIncomeRecord(a,p,guard,scope));
for(const s of [{...scope,month:'2027-01'},{...scope,person:'sae'},{...scope,uid:'other'},{...scope,uid:null}])assert.throws(()=>reviewedIncomeRecord(a,{income:12},guard,s));
assert.throws(()=>reviewedIncomeRecord({...a,income:9},{income:12},guard,scope));
console.log('PASS: missing versus zero; manual integer validation; record and identity scope; minimal allowlisted patch only');

assert.deepEqual(pdfSupplementPlan({grossIncome:'',income:'120000'},{grossIncome:150000,income:120000}),{conflicts:[],changes:{grossIncome:150000}});
assert.deepEqual(pdfSupplementPlan({income:'0',grossIncome:'150000'},{income:120000,grossIncome:150000}),{conflicts:['income'],changes:{income:120000}});
assert.deepEqual(pdfSupplementPlan({incomeTax:'-100',residentTax:'0'},{incomeTax:-100,residentTax:100}),{conflicts:['residentTax'],changes:{residentTax:100}});
assert.deepEqual(pdfSupplementPlan({income:'120000'},{income:120000}),{conflicts:[],changes:{}});
assert.throws(()=>pdfSupplementPlan({income:''},{income:NaN}));
console.log('PASS: supplement blanks, preserve same values and explicit zero, disclose mismatches, reject invalid candidate, same-file re-import no-op');

assert.deepEqual(pdfSupplementPlan({income:''},{income:125000},{income:'120000'}),{conflicts:['income'],changes:{income:125000}});
