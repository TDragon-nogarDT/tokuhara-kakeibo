// Candidate-only until legacy-write protection is verified at release.
import {targetPayrollSheet} from './core.mjs';
export const detailKinds=['salary','bonus'];
export const detailLabels={incomeTax:'所得税',residentTax:'住民税',socialInsurance:'社会保険料合計',otherDeductions:'その他控除合計',adjustments:'調整額（明細記載の符号）',deductionTotal:'控除合計',nonTaxablePay:'非課税支給額',taxablePay:'課税支給額'};
export const detailKeys=Object.keys(detailLabels);
export const signedDetailKeys=['incomeTax','residentTax','deductionTotal','adjustments'];
export const basicKeys={salary:['grossIncome','income'],bonus:['grossBonus','bonus']};
const key='payrollDetailsV1',own=(o,k)=>Object.hasOwn(o??{},k);
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(v,ks)=>obj(v)&&Object.keys(v).length===ks.length&&ks.every(k=>own(v,k));
const amount=(n,signed=false)=>Number.isSafeInteger(n)&&n>=(signed?-1e9:0)&&n<=1e9;
const iso=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const assert=(ok,msg='税金・控除内訳の形式が不正です')=>{if(!ok)throw Error(msg);};
const money=n=>typeof n==='number'&&amount(n)?n:typeof n==='string'&&/^\d{1,10}$/.test(n)&&amount(Number(n))?Number(n):null;
export function basisOf(record,kind){const [g,n]=basicKeys[kind];return {gross:money(record?.[g]),net:money(record?.[n])};}
const validBasis=b=>exact(b,['gross','net'])&&amount(b.gross)&&b.gross>0&&amount(b.net)&&b.net<=b.gross;
export function validateDetail(d,kind,sheet){
 assert(detailKinds.includes(kind));
 assert(exact(d,['schema','payMonth','basis',...detailKeys,'confirmedAt'])&&d.schema===1&&iso(d.confirmedAt)&&validBasis(d.basis));
 assert(targetPayrollSheet(kind,d.payMonth)===sheet,'支給月と保存先が一致しません');
 assert(detailKeys.every(k=>d[k]===null||amount(d[k],signedDetailKeys.includes(k)))&&detailKeys.some(k=>d[k]!==null));
 return d;
}
export function readDetails(record,sheet){
 if(!own(record,key))return {salary:null,bonus:null};
 const all=record[key];assert(exact(all,detailKinds));
 for(const kind of detailKinds)if(all[kind]!==null)validateDetail(all[kind],kind,sheet);
 return all;
}
export function detailsMatch(d,record,kind){const b=basisOf(record,kind);return !!d&&d.basis.gross===b.gross&&d.basis.net===b.net;}
export function detailDraft(d){return Object.fromEntries(detailKeys.map(k=>[k,d?.[k]==null?'':String(d[k])]));}
export function parseDetailDraft(draft){
 assert(exact(draft,detailKeys));
 return Object.fromEntries(detailKeys.map(k=>{
  const s=draft[k],signed=signedDetailKeys.includes(k);
  assert(typeof s==='string');if(s==='')return [k,null];
  assert((signed?/^-?\d{1,10}$/:/^\d{1,10}$/).test(s)&&amount(Number(s),signed),'内訳は円単位の整数（上限10億円）で入力してください');
  return [k,Number(s)];
 }));
}
export function detailPayMonth(sheet,kind){const [y,m]=sheet.split('-').map(Number);return kind==='salary'?(m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0')):sheet;}
export function createDetail(draft,kind,sheet,record,now){
 const d={schema:1,payMonth:detailPayMonth(sheet,kind),basis:basisOf(record,kind),...parseDetailDraft(draft),confirmedAt:now};
 return validateDetail(d,kind,sheet);
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Clear or reconfirm details atomically with any change to the associated
// base amount. Keep unrelated kind and expense properties unchanged.
export function makeDetailsPatch(record,next,drafts,intents,sheet,now){
 const before=readDetails(record,sheet),after={...before};let changed=false;
 for(const kind of detailKinds){
  const d=before[kind],intent=intents[kind]??'keep',draft=drafts[kind];
  const amountsChanged=!equal(basisOf(record,kind),basisOf(next,kind));
  const fieldsChanged=!equal(detailDraft(d),draft);
  assert(['keep','confirm','remove'].includes(intent));
  if(intent==='remove'){after[kind]=null;changed||=d!==null;continue;}
  if(intent==='confirm'){after[kind]=createDetail(draft,kind,sheet,next,now);changed||=!equal(d,after[kind]);continue;}
  assert(!fieldsChanged&&!(d&&amountsChanged),'内訳を再確認するか、取り消してから保存してください');
 }
 return changed?{[key]:after}:{};
}
export function validateDetailsTransition(record,next,sheet,{allowDetails=false,hasDetailPatch=false}={}){
 const before=readDetails(record,sheet),after=readDetails(next,sheet);
 if(hasDetailPatch&&!allowDetails)throw Error('内訳の保存は無効です');
 for(const kind of detailKinds){
  const old=before[kind],d=after[kind],changed=!equal(old,d),amountsChanged=!equal(basisOf(record,kind),basisOf(next,kind));
  if(changed)assert(hasDetailPatch&&allowDetails);
  if(d&&(changed||amountsChanged))assert(detailsMatch(d,next,kind)&&changed,'変更した基本額と内訳を同時に確認してください');
  if(old&&amountsChanged)assert(changed,'内訳の再確認が必要です');
 }
}
export function attachPayrollDetails(report,records,detailStates=null){
 const people=report.people.map((p,i)=>({...p,rows:p.rows.map(r=>{
  if(r.status==='future')return r;
  const month=Number(r.payMonth.slice(5)),index=(r.kind==='salary'?month:month-1)*2+i,source=records[index];
  try{
   const detail=readDetails(source,r.sourceMonth)[r.kind];
   if(detailStates){const state=detailStates[index]?.[r.kind];if(state==='invalid'||state==='stale')return {...r,payrollDetail:{state,record:null}};if(state!=='recorded')return r;}
   if(!detail)return r;
   const state=detailsMatch(detail,source,r.kind)&&r.status!=='inconsistent'?'recorded':'stale';
   return {...r,payrollDetail:{state,record:detail}};
  }catch{return {...r,payrollDetail:{state:'invalid',record:null}};}
 })}));
 return {...report,people};
}
export function summarizeDetails(rows){
 const eligible=rows.filter(r=>r.status!=='future');
 const recorded=eligible.filter(r=>r.payrollDetail?.state==='recorded');
 const excluded=eligible.filter(r=>['stale','invalid'].includes(r.payrollDetail?.state));
 const baseCount=eligible.filter(r=>r.gross>0||r.net>0||r.payrollDetail).length;
 return {eligible:baseCount,recorded:recorded.length,excluded:excluded.length,amounts:Object.fromEntries(detailKeys.map(k=>{
  const known=recorded.map(r=>r.payrollDetail.record[k]).filter(v=>v!==null);
  return [k,{value:known.length?known.reduce((a,b)=>a+b,0):null,count:known.length}];
 }))};
}
export function validatePersonalDetails(key,raw){
 if(!key.startsWith('personal_'))return null;
 const m=/^personal_(\d{4}-(?:0[1-9]|1[0-2]))_(tocchan|sae)$/.exec(key);
 if(!m)return null;
 const record=typeof raw==='string'?JSON.parse(raw):raw;
 return readDetails(record,m[1]);
}
export function detailRestoreEntries(data){
 const entries=[];
 for(const k of Object.keys(data).filter(k=>k.startsWith('personal_')).sort()){
  const d=validatePersonalDetails(k,data[k]);if(!d)continue;
  for(const kind of detailKinds)if(d[kind]){
   const record=JSON.parse(data[k]),b=basisOf(record,kind);
   entries.push([k+':'+kind,k,kind,JSON.stringify([d[kind],b]),d[kind]]);
  }
 }
 return entries;
}
export function reviewDetailRestore(current,incoming){
 const before=detailRestoreEntries(current),after=detailRestoreEntries(incoming),map=new Map(before.map(e=>[e[0],e])),afterKeys=new Set(after.map(e=>e[0]));
 for(const e of before)if(!afterKeys.has(e[0]))throw Error('バックアップに既存の給与・賞与控除内訳がありません。復元を中止しました: '+e[1]);
 const rows=after.map(e=>{const old=map.get(e[0]);return {key:e[1],kind:e[2],changed:old?.[3]!==e[3],rollback:!!old&&e[4].confirmedAt<old[4].confirmedAt};});
 return {before:before.map(e=>[e[0],e[3]]),summary:{records:rows.length,changed:rows.filter(r=>r.changed).length,rollback:rows.filter(r=>r.rollback).length,rows:rows.filter(r=>r.changed)}};
}
