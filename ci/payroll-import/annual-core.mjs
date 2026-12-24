// Pure annual records. No source documents, text, names or taxes inferred.
export const people=['tocchan','sae'];
export const amounts=['payment','employmentIncome','incomeDeductions','withholdingTax','socialInsuranceTotal','socialInsuranceInner','basicDeduction','spouseDeduction','lifeInsuranceDeduction','earthquakeInsuranceDeduction','housingLoanTaxCredit'];
const amt=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e9;
const yearOk=y=>Number.isInteger(y)&&y>=1900&&y<=9998;
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const iso=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s));
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const keys=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const check=(ok,msg='源泉徴収票の保存形式が不正です')=>{if(!ok)throw Error(msg);};
export const blankReconciliation=()=>({payrollCoverageConfirmed:false,excludedFromTaxable:null,notInPayrollGross:null,sourceDigest:null,slipDigest:null,checkedAt:null});
export function annualKey(year,person){check(yearOk(year)&&people.includes(person),'対象年・人物が不正です');return 'tokuhara-income-tax-'+year+'-'+person+'-v1';}
export function emptyAnnual(year,person){annualKey(year,person);return {schema:1,year,person,revision:0,coverage:'unknown',noEmploymentIncomeConfirmed:false,slips:[],reconciliation:blankReconciliation(),updatedAt:null};}
export function validateAnnual(record,year,person){
 annualKey(year,person);
 check(keys(record,Object.keys(emptyAnnual(year,person)))&&record.schema===1&&record.year===year&&record.person===person&&Number.isSafeInteger(record.revision)&&record.revision>=1&&iso(record.updatedAt));
 check(['all','partial','unknown'].includes(record.coverage)&&typeof record.noEmploymentIncomeConfirmed==='boolean'&&Array.isArray(record.slips)&&record.slips.length<=20);
 const ids=new Set(),labels=new Set();
 for(const s of record.slips){
  check(keys(s,['id','payerLabel','active','adjustmentStatus','overlap','includedBy',...amounts,'verifiedAt','updatedAt'])&&uuid(s.id)&&!ids.has(s.id)&&s.active===true&&typeof s.payerLabel==='string'&&s.payerLabel.trim()===s.payerLabel&&s.payerLabel.length>=1&&s.payerLabel.length<=30&&!/[\u0000-\u001f]/.test(s.payerLabel)&&!labels.has(s.payerLabel.normalize('NFKC').toLowerCase()),'票の識別名は重複しない30文字以内にしてください');
  ids.add(s.id); labels.add(s.payerLabel.normalize('NFKC').toLowerCase());
  check(['adjusted','unadjusted','unknown'].includes(s.adjustmentStatus)&&['independent','included','unknown'].includes(s.overlap)&&iso(s.verifiedAt)&&iso(s.updatedAt));
  check(amt(s.payment)&&amounts.slice(1).every(k=>s[k]===null||amt(s[k])),'金額は0以上の整数（10億円以下）で入力してください');
  check(s.socialInsuranceInner===null||(s.socialInsuranceTotal!==null&&s.socialInsuranceInner<=s.socialInsuranceTotal),'社会保険料等の内書は合計額以下にしてください');
  check(s.overlap==='included'?uuid(s.includedBy)&&s.id!==s.includedBy:s.includedBy===null,'重複関係を確認してください');
 }
 for(const s of record.slips.filter(s=>s.overlap==='included'))check(record.slips.some(t=>t.id===s.includedBy&&t.overlap==='independent'),'含まれる先は独立した票を指定してください');
 check(!record.noEmploymentIncomeConfirmed||(record.slips.length===0&&record.coverage==='all'));
 if(record.coverage==='all')check(record.noEmploymentIncomeConfirmed||(record.slips.length>0&&record.slips.some(s=>s.overlap==='independent')&&!record.slips.some(s=>s.overlap==='unknown')),'全票の重複関係を解決してから確定してください');
 const r=record.reconciliation;
 check(keys(r,Object.keys(blankReconciliation()))&&typeof r.payrollCoverageConfirmed==='boolean');
 if(r.payrollCoverageConfirmed)check(record.coverage==='all'&&amt(r.excludedFromTaxable)&&amt(r.notInPayrollGross)&&digest(r.sourceDigest)&&digest(r.slipDigest)&&iso(r.checkedAt));
 else check(JSON.stringify(r)===JSON.stringify(blankReconciliation())||Object.entries(blankReconciliation()).every(([k,v])=>r[k]===v));
 return record;
}
export function parseAnnual(raw,year,person){if(raw===null)return emptyAnnual(year,person);check(typeof raw==='string'&&raw.length<100000);return validateAnnual(JSON.parse(raw),year,person);}
export function annualPayment(r){
 const included=r.slips.filter(s=>s.overlap==='independent');
 const sum=k=>included.length&&included.every(s=>s[k]!==null)?included.reduce((a,s)=>a+s[k],0):null;
 const payment=r.noEmploymentIncomeConfirmed?0:sum('payment');
 return {payment,withholdingTax:r.noEmploymentIncomeConfirmed?0:sum('withholdingTax'),socialInsuranceTotal:r.noEmploymentIncomeConfirmed?0:sum('socialInsuranceTotal'),confirmed:r.coverage==='all',unknown:r.slips.filter(s=>s.overlap==='unknown').length};
}
export function updateAnnual(record,change,now){
 const next={...record,revision:record.revision+1,updatedAt:now};
 if(change.type==='upsert'){
  const s=change.slip;
  next.slips=record.slips.some(v=>v.id===s.id)?record.slips.map(v=>v.id===s.id?s:v):[...record.slips,s];
  next.coverage='unknown';next.noEmploymentIncomeConfirmed=false;next.reconciliation=blankReconciliation();
 }else if(change.type==='remove'){
  check(record.slips.some(s=>s.id===change.id));
  next.slips=record.slips.filter(s=>s.id!==change.id).map(s=>s.includedBy===change.id?{...s,overlap:'unknown',includedBy:null,updatedAt:now}:s);
  next.coverage='unknown';next.noEmploymentIncomeConfirmed=false;next.reconciliation=blankReconciliation();
 }else if(change.type==='coverage'){
  next.coverage=change.coverage;next.noEmploymentIncomeConfirmed=change.noEmploymentIncomeConfirmed===true;next.reconciliation=blankReconciliation();
 }else if(change.type==='reconcile'){
  next.reconciliation=change.reconciliation;
 }else throw Error('unknown change');
 return validateAnnual(next,record.year,record.person);
}
export function summarizePayroll(rows){
 const eligible=rows.filter(r=>r.status!=='future');
 const sum=k=>{const v=eligible.filter(r=>r.status!=='inconsistent'&&r[k]>0);return v.length?v.reduce((a,r)=>a+r[k],0):null;};
 return {gross:sum('gross'),net:sum('net'),salaryGrossMonths:eligible.filter(r=>r.kind==='salary'&&r.status!=='inconsistent'&&r.gross>0).length,eligibleSalaryMonths:eligible.filter(r=>r.kind==='salary').length,missing:eligible.filter(r=>r.status!=='paired').length,rows:eligible};
}
export function compareAnnual(payroll,record){
 const a=annualPayment(record),g=payroll?.gross??null;
 return {...a,gross:g,net:payroll?.net??null,difference:g!==null&&a.payment!==null?g-a.payment:null};
}
export function householdAnnual(records){
 const data=records.map(r=>r?annualPayment(r):null),known=data.filter(a=>a?.payment!==null&&a?.payment!==undefined);
 return {payment:known.length?known.reduce((n,a)=>n+a.payment,0):null,confirmed:data.length===2&&data.every(a=>a?.confirmed&&a.payment!==null)};
}
export function formSlip(draft,{id,now,verifiedAt=now}){
 const slip={id,payerLabel:String(draft.payerLabel??'').trim(),active:true,adjustmentStatus:draft.adjustmentStatus,overlap:draft.overlap,includedBy:draft.overlap==='included'?draft.includedBy:null};
 for(const k of amounts){const s=draft[k];check(typeof s==='string'&&(s===''||/^\d{1,10}$/.test(s)),'金額は0以上の整数で入力してください');slip[k]=s===''?null:Number(s);}
 return {...slip,verifiedAt,updatedAt:now};
}
// Hash only the comparison's normalized numeric data, identities and coverage.
// Ignore expense edits and unrelated metadata, and never log fingerprints.
export async function annualFingerprints(payroll,record,subtle=globalThis.crypto?.subtle){
 check(payroll&&record&&subtle,'照合対象がありません');
 const hash=async value=>Array.from(new Uint8Array(await subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(x=>x.toString(16).padStart(2,'0')).join('');
 const source=payroll.rows.map(r=>[r.kind,r.payMonth,r.status,r.gross,r.net,...(r.payrollDetail?[r.payrollDetail.state,r.payrollDetail.record]:[])]);
 const slips=record.slips.map(s=>[s.id,s.overlap,s.includedBy,...amounts.map(k=>s[k])]).sort((a,b)=>a[0].localeCompare(b[0]));
 return {sourceDigest:await hash([record.year,record.person,source]),slipDigest:await hash([record.year,record.person,record.coverage,record.noEmploymentIncomeConfirmed,slips])};
}
export async function makeReconciliation(payroll,record,values,now){
 const a=compareAnnual(payroll,record);
 check(a.confirmed&&a.gross!==null&&a.payment!==null,'給与収入と額面の確認が必要です');
 check(amt(values.excludedFromTaxable)&&amt(values.notInPayrollGross),'該当なしの場合も0円を入力してください');
 return {payrollCoverageConfirmed:true,excludedFromTaxable:values.excludedFromTaxable,notInPayrollGross:values.notInPayrollGross,...await annualFingerprints(payroll,record),checkedAt:now};
}
export async function reconciliationStatus(payroll,record){
 const a=compareAnnual(payroll,record),r=record.reconciliation;
 if(!r.payrollCoverageConfirmed)return {status:'unconfirmed',residual:null};
 if(!payroll||!a.confirmed||a.gross===null||a.payment===null)return {status:'stale',residual:null};
 const d=await annualFingerprints(payroll,record);
 if(d.sourceDigest!==r.sourceDigest||d.slipDigest!==r.slipDigest)return {status:'stale',residual:null};
 return {status:'checked',residual:a.gross-r.excludedFromTaxable+r.notInPayrollGross-a.payment};
}
