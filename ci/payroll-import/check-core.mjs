import assert from 'node:assert/strict';
import {parsePayrollCandidates as parse,targetPayrollSheet,proposeMonthlyValues,textRows} from './core.mjs';
const rows=(input)=>input.map((s,i)=>({str:s,dir:'ltr',width:10*s.length,transform:[10,0,0,10,50,750-20*i]}));
const salary=['給与明細書','支給日: ２０２６年１２月２５日','総支給額: 500,000 円','差引支給額: 385,000 円','所得税: -12000','住民税: 0'];
const p=parse([rows(salary)],'salary');
assert.equal(p.status,'review'); assert.equal(p.fields.gross.value,500000);assert.equal(p.fields.net.value,385000);
assert.equal(p.fields.incomeTax.value,-12000);assert.equal(p.fields.residentTax.value,0);assert.equal(p.fields.socialInsurance.value,null);
assert.equal(p.payMonth.value,'2026-12');
assert.equal(targetPayrollSheet('salary','2026-12'),'2027-01');
assert.equal(targetPayrollSheet('bonus','2026-12'),'2026-12');
assert.equal(targetPayrollSheet('salary','2026-01'),'2026-02');
for(const invalid of ['2026-00','2026-13','2026-2','9999-12','1899-01','2026-12-25'])assert.throws(()=>targetPayrollSheet('salary',invalid));
assert.equal(parse([rows(salary)],'bonus').status,'manual');
assert.equal(parse([rows(salary),rows(salary)],'salary').status,'manual');
assert.equal(parse([rows(['給与明細書','賞与明細書',...salary.slice(1)])],'salary').status,'manual');
assert.equal(parse([rows([])],'salary').status,'manual');
for(const amount of ['1,00','1000.0','-1000','1000000001','10万円','10 20円']) {
 // Space-separated digits are ambiguous and must not be joined as money.
 assert.equal(parse([rows(['給与明細書','総支給額: '+amount])],'salary').fields.gross.value,null,amount);
}
assert.equal(parse([rows([...salary,'総支給額:500000'])],'salary').fields.gross.state,'ambiguous');
assert.equal(parse([rows(['給与明細書','総支給額:','差引支給額: 0'])],'salary').fields.gross.state,'blank');
assert.equal(parse([rows(['給与明細書','勤務対象年月:2026年11月','支給日:2026年12月25日'])],'salary').payMonth.value,'2026-12');
assert.equal(parse([rows(['給与明細書','勤務対象年月:2026年11月'])],'salary').payMonth.value,null);
assert.equal(parse([rows(['給与明細書','支給日:2026年2月30日'])],'salary').payMonth.value,null);
const annual=parse([rows(['令和8年分 給与所得の源泉徴収票','支払金額:7000000','源泉徴収税額:0','社会保険料等の金額:','内:10000'])],'withholding');
assert.equal(annual.year.value,2026);assert.equal(annual.fields.payment.value,7000000);assert.equal(annual.fields.withholdingTax.value,0);
assert.equal(annual.fields.socialInsuranceTotal.state,'blank');
const existing={grossIncome:100, income:90,grossBonus:400,bonus:360,expenses:[{id:'synthetic'}]};
const a=proposeMonthlyValues('salary','2026-12','2027-01',existing,{gross:500000,net:null});
assert.deepEqual(a.changes,{grossIncome:500000}); assert.equal(a.preview.income,90);assert.equal(a.preview.bonus,360);assert.equal(existing.grossIncome,100);
const b=proposeMonthlyValues('bonus','2026-12','2026-12',existing,{gross:800000,net:650000});
assert.equal(b.preview.grossIncome,100);assert.equal(b.preview.income,90);assert.equal(b.preview.bonus,650000);assert.deepEqual(b.preview.expenses,existing.expenses);
assert.throws(()=>proposeMonthlyValues('salary','2026-12','2026-12',existing,{gross:500000,net:100}));
assert.throws(()=>proposeMonthlyValues('salary','2026-12','2027-01',existing,{gross:-1}));
assert.equal(parse([Array(5001).fill({str:'x'})],'salary').status,'manual');
assert.throws(()=>textRows([{str:'x',transform:[10,3,0,10,1,2],width:1}]));
console.log('PASS strict payroll candidate core: kind/amount/date/blank/duplicate/boundaries/month mapping/non-overwrite/limits');
