import assert from 'node:assert/strict';
import {validateCandidate} from './isolated-client.mjs';
const blank=()=>({state:'unread',value:null});
const input={status:'review',kind:'salary',year:null,payMonth:{state:'candidate',value:'2026-12'},fields:Object.fromEntries(['gross','net','incomeTax','residentTax','socialInsurance','otherDeductions','adjustments','deductionTotal','nonTaxablePay','taxablePay'].map(k=>[k,blank()]))};
input.fields.gross={state:'candidate',value:500000};input.fields.net={state:'candidate',value:0};
assert.deepEqual(validateCandidate(input,'salary'),input);
for(const mutate of [x=>x.raw='synthetic-only',x=>x.fields.gross.value='500000',x=>x.fields.gross.value=-1,x=>x.fields.gross.value=1e10,x=>x.fields.net.value=0.5,x=>x.fields.gross.extra='name',x=>x.payMonth.value='2026-13',x=>x.payMonth.value='9999-01',x=>x.fields.net.state='unknown',x=>x.fields.other=blank(),x=>delete x.fields.net,x=>x.year={state:'candidate',value:2026},x=>x.fields.gross.state='blank']){
 const malformed=structuredClone(input);mutate(malformed);assert.deepEqual(validateCandidate(malformed,'salary'),{status:'manual',reason:'sandbox-unavailable'});
}
assert.equal(validateCandidate(input,'bonus').status,'manual');
assert.deepEqual(validateCandidate({status:'manual',reason:'synthetic private text',raw:'not allowed'},'salary'),{status:'manual',reason:'sandbox-unavailable'});
console.log('PASS strict cross-boundary result allowlist and candidate-only values');
const fallback=structuredClone(input);fallback.kindState='user-confirm';fallback.fields.deductionTotal={state:'candidate',value:500000};
assert.deepEqual(validateCandidate(fallback,'salary'),fallback);
for(const mutate of [x=>x.kindState='guessed',x=>x.fields.deductionTotal=blank(),x=>x.payMonth=blank(),x=>x.fields.net.value=600000,x=>x.raw='private']){
 const bad=structuredClone(fallback);mutate(bad);assert.equal(validateCandidate(bad,'salary').status,'manual');
}
for(const reason of ['kind-title-not-found','kind-title-with-labels'])assert.deepEqual(validateCandidate({status:'manual',reason},'salary'),{status:'manual',reason});
console.log('PASS unconfirmed type metadata validated with mandatory amount and date anchors');
const diag={gross:'candidate',net:'unread',deductionTotal:'blank',payMonth:'ambiguous'};
assert.deepEqual(validateCandidate({status:'manual',reason:'kind-title-with-labels',diagnostic:diag},'salary'),{status:'manual',reason:'kind-title-with-labels',diagnostic:diag});
for(const bad of [{...diag,net:'12345'},{...diag,extra:'sample'},{gross:'candidate'}]){
 assert.deepEqual(validateCandidate({status:'manual',reason:'kind-title-with-labels',diagnostic:bad},'salary'),{status:'manual',reason:'sandbox-unavailable'});
}
console.log('PASS failure diagnostics expose only allowlisted field states');
