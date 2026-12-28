import assert from 'node:assert/strict';
import {parsePayrollCandidates as parse,targetPayrollSheet,proposeMonthlyValues,textRows} from './core.mjs';
const rows=(input)=>input.map((s,i)=>({str:s,dir:'ltr',width:10*s.length,transform:[10,0,0,10,50,750-20*i]}));
const salary=['給与明細書','支給日: ２０２６年１２月２５日','総支給額: 500,000 円','差引支給額: 385,000 円','所得税: -12000','住民税: 0'];
const p=parse([rows(salary)],'salary');
assert.equal(p.status,'review'); assert.equal(p.fields.gross.value,500000);assert.equal(p.fields.net.value,385000);
assert.equal(p.fields.incomeTax.value,-12000);assert.equal(p.fields.residentTax.value,0);assert.equal(p.fields.socialInsurance.value,null);
assert.equal(p.payMonth.value,'2026-12');
const deductions=parse([rows([...salary,'その他控除合計: 1234','調整額: -555','社会保険料合計: 10000','控除合計: 7000','非課税支給額: 500','課税支給額: 499500'])],'salary');
assert.equal(deductions.fields.otherDeductions.value,1234);
assert.equal(deductions.fields.adjustments.value,-555);
assert.equal(deductions.fields.socialInsurance.value,10000);
assert.equal(deductions.fields.deductionTotal.value,7000);
assert.equal(deductions.fields.nonTaxablePay.value,500);
assert.equal(deductions.fields.taxablePay.value,499500);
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
// Physically aligned columns, header and amounts on separate lines.
const grid=(lines)=>lines.flatMap(([y,cells])=>cells.map(([x,s,w])=>({str:s,dir:'ltr',width:w??s.length*10,transform:[10,0,0,10,x,y]})));
const tableHeader=[740,[[40,'支払金額',40],[180,'給与所得控除後の金額',100],[330,'所得控除の額の合計額',100],[480,'源泉徴収税額',60]]];
const tableTitle=[770,[[40,'令和8年分 給与所得の源泉徴収票',184]]];
const tableBody=[720,[[40,'7,000,000',50],[180,'5,100,000',50],[330,'1,550,000',50],[480,'0',5]]];
let t=parse([grid([tableTitle,tableHeader,tableBody])],'withholding');
assert.equal(t.year.value,2026);assert.equal(t.fields.payment.value,7000000);assert.equal(t.fields.employmentIncome.value,5100000);assert.equal(t.fields.incomeDeductions.value,1550000);assert.equal(t.fields.withholdingTax.value,0);
t=parse([grid([tableTitle,tableHeader,[720,tableBody[1].filter(c=>c[0]!==330)]])],'withholding');
assert.equal(t.fields.incomeDeductions.state,'blank');assert.equal(t.fields.withholdingTax.value,0);
t=parse([grid([tableTitle,tableHeader,tableBody,[704,[[40,'2000',24],[180,'3000',24]]]])],'withholding');
assert.equal(t.fields.payment.value,null);assert.equal(t.fields.withholdingTax.value,null);
t=parse([grid([tableTitle,tableHeader,[720,[[40,'7,000 000',50],[180,'5,100,000',50]]]])],'withholding');
assert.equal(t.fields.payment.value,null);
t=parse([grid([tableTitle,tableHeader,tableBody,[695,[[40,'支払金額:8000000',130]]]])],'withholding');
assert.equal(t.fields.payment.state,'ambiguous');
const monthlyHeader=[730,[[40,'総支給額',40],[200,'差引支給額',50],[360,'所得税',30]]];
for(const [kind,title] of [['salary','給与明細書'],['bonus','賞与明細書']]){
 t=parse([grid([[770,[[40,title,50]]],[750,[[40,'支給日:2026年12月25日',135]]],monthlyHeader,[712,[[40,'500000',36],[200,'385000',36],[360,'-12000',36]]]])],kind);
 assert.equal(t.fields.gross.value,500000);assert.equal(t.fields.net.value,385000);assert.equal(t.fields.incomeTax.value,-12000);assert.equal(t.payMonth.value,'2026-12');
}
console.log('PASS table columns: annual/salary/bonus, blanks vs zero, duplicate/ambiguous numeric row rejection');
// Independent local tables with unregistered auxiliary columns and a second
// layout: all values/positions are invented; no employer identity is involved.
const localPay=grid([
 [770,[[120,'給料支給明細書',70]]],
 [740,[[110,'支給年月',40],[230,'氏名',20],[350,'氏名コード',50],[520,'備考',20]]],
 [724,[[100,'2025 年 10 月',62],[225,'サンプル',40],[350,'123',18],[520,'参考',20]]],
 [690,[[110,'支給合計',40],[225,'控除合計',40],[350,'別途支給金品',60],[520,'参考欄',30]]],
 [674,[[122,'420,000',42],[242,'90,000',36],[371,'2,000',30],[520,'99,999',36]]],
 [650,[[110,'当月前渡金',50],[275,'差引支給額',50],[520,'参考欄',30]]],
 [634,[[140,'0',6],[320,'332,000',42],[520,'999',18]]]
]);
let z=parse([localPay],'salary');
assert.equal(z.payMonth.value,'2025-10');
assert.equal(z.fields.gross.value,420000);
assert.equal(z.fields.deductionTotal.value,90000);
assert.equal(z.fields.net.value,332000);
assert.equal(z.fields.taxablePay.value,null);
assert.equal(parse([localPay],'bonus').status,'manual');
z=parse([grid([[770,[[40,'給料明細書',50]]],[730,[[40,'支給合計',40],[180,'別途支給金品',60],[360,'参考',20]]],[712,[[185,'3000',24],[360,'999',18]]]])],'salary');
assert.equal(z.fields.gross.value,null,'an adjacent auxiliary amount cannot populate an empty gross cell');
z=parse([grid([[770,[[40,'給与支給明細',60]]],[750,[[40,'支給日:2025年10月20日',135]]],[730,[[40,'課税支給総額: 210000',130]]],[700,[[40,'総支給額: 250000',130]]],[680,[[40,'差引支給額: 200000',130]]]])],'salary');
assert.equal(z.fields.gross.value,250000);assert.equal(z.fields.taxablePay.value,210000);assert.equal(z.fields.net.value,200000);
console.log('PASS alternative salary titles, local tables, explicit auxiliary boundaries and date column');
const fragmented=grid([[770,[[40,'参考',20],[80,'給料',20],[112,'支給',20],[144,'明細書',30],[177,'控え',20]]]]);
const tail=rows(salary.slice(1)).map(s=>({...s,transform:[...s.transform.slice(0,5),s.transform[5]-30]}));
assert.equal(parse([[...fragmented,...tail]],'salary').status,'review');
assert.equal(parse([[...fragmented,...tail]],'bonus').status,'manual');
const unknown=['支給明細（サンプル）',...salary.slice(1),'控除合計: 115000'];
let u=parse([rows(unknown)],'salary');
assert.equal(u.kindState,'user-confirm');assert.equal(u.fields.gross.value,500000);
assert.equal(parse([rows(unknown.filter(s=>!s.startsWith('控除合計')))],'salary').reason,'kind-title-with-labels');
assert.equal(parse([rows(unknown.filter(s=>!s.startsWith('支給日')))],'salary').status,'manual');
assert.equal(parse([rows(['参考 賞与明細書 控え',...unknown.slice(1)])],'salary').status,'manual');
assert.equal(parse([rows(['別の資料'])],'salary').reason,'kind-title-not-found');
assert.equal(parse([rows(['参考資料','支払金額:500000','源泉徴収税額:1000'])],'withholding').status,'manual');
console.log('PASS fragmented titles and explicitly user-confirmed monthly candidates; mismatches stay blocked');
// Neighboring vertical sections interleave PDF text rows without sharing a cell.
const interleaved=grid([
 [770,[[120,'給料支給明細書',70]]],
 [740,[[110,'支給年月',40],[230,'氏名',20],[350,'氏名コード',50],[520,'備考',20]]],
 [732,[[520,'別の項目',40],[650,'999',18]]],
 [724,[[100,'2025 年 10 月',62],[225,'サンプル',40],[350,'123',18],[520,'参考',20]]],
 [690,[[110,'支給合計',40],[225,'控除合計',40],[350,'別途支給金品',60],[520,'参考欄',30]]],
 [682,[[520,'別の項目',40],[650,'999',18]]],
 [674,[[122,'420,000',42],[242,'90,000',36],[371,'2,000',30],[520,'99,999',36]]],
 [650,[[110,'当月前渡金',50],[275,'差引支給額',50],[520,'参考欄',30]]],
 [642,[[520,'別の項目',40],[650,'999',18]]],
 [634,[[140,'0',6],[320,'332,000',42],[520,'999',18]]]
]);
const inter=parse([interleaved],'salary');
assert.equal(inter.fields.gross.value,420000);assert.equal(inter.fields.net.value,332000);assert.equal(inter.payMonth.value,'2025-10');
const unknownInter=interleaved.map(x=>x.str==='給料支給明細書'?{...x,str:'別の表題'}:x);
assert.equal(parse([unknownInter],'salary').kindState,'user-confirm');
// Never skip a row intersecting the local table; do not borrow from a lower row.
const blocked=interleaved.map(x=>x.transform[5]===682&&x.transform[4]===520?{...x,transform:[10,0,0,10,225,682]}:x);
assert.notEqual(parse([blocked],'salary').fields.gross.state,'candidate');
const diagnostic=parse([rows(unknown.filter(s=>!s.startsWith('控除合計')))],'salary');
assert.deepEqual(diagnostic.diagnostic,{gross:'candidate',net:'candidate',deductionTotal:'unread',payMonth:'candidate'});
assert(!JSON.stringify(diagnostic).includes('500000'));
console.log('PASS independent side-table rows and privacy-safe value-free failure diagnostics');
