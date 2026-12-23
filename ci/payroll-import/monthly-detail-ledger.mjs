// Atomic root-write plan and validation. No direct I/O.
// A preserved history does not mean that its contents are still current.
import {readDetails,detailsMatch,detailKinds,validateDetailsTransition} from './payroll-details.mjs';
const prefix='tokuhara-payroll-detail-ledger-',marker='payrollDetailRevisionV1';
const assert=(v,msg='給与・賞与の履歴形式が不正です')=>{if(!v)throw Error(msg);};
const sha=/^[a-f0-9]{64}$/;
function scope(sheet,person){
 assert(/^\d{4}-(0[1-9]|1[0-2])$/.test(sheet)&&['tocchan','sae'].includes(person));
 return prefix+sheet+'-'+person+'-r';
}
const hash=async(raw,subtle)=>Array.from(new Uint8Array(await subtle.digest('SHA-256',new TextEncoder().encode(raw))),n=>n.toString(16).padStart(2,'0')).join('');
function key(sheet,person,revision){
 assert(Number.isSafeInteger(revision)&&revision>=1&&revision<=999999);
 return scope(sheet,person)+String(revision).padStart(6,'0')+'-v1';
}
const personal=(sheet,person)=>'personal_'+sheet+'_'+person;
export const isMonthlyDetailLedgerKey=k=>typeof k==='string'&&k.startsWith(prefix);
export function validateMonthlyMarker(record){
 if(!Object.hasOwn(record??{},marker))return;
 const r=record[marker];assert(r&&Object.keys(r).length===2&&Number.isSafeInteger(r.revision)&&r.revision>=1&&r.revision<=999999&&typeof r.digest==='string'&&sha.test(r.digest));
}
export function validateMonthlyDetailLedgerEntry(k,raw){
 const m=/^tokuhara-payroll-detail-ledger-(\d{4}-(?:0[1-9]|1[0-2]))-(tocchan|sae)-r(\d{6})-v1$/.exec(k);
 assert(m&&typeof raw==='string'&&raw.length<10000);
 const revision=Number(m[3]),e=JSON.parse(raw);
 assert(revision>=1&&e&&Object.keys(e).length===4&&e.schema===1&&e.revision===revision&&Object.hasOwn(e,'details')&&(revision===1?e.previous===null:typeof e.previous==='string'&&sha.test(e.previous)));
 return {sheet:m[1],person:m[2],entry:e,details:readDetails({payrollDetailsV1:e.details},m[1])};
}
export async function validateAllMonthlyDetailLedgers(root,subtle=globalThis.crypto?.subtle){
 const scopes=new Map();
 for(const [k,raw] of Object.entries(root)){
  if(isMonthlyDetailLedgerKey(k)){const {sheet,person}=validateMonthlyDetailLedgerEntry(k,raw);scopes.set(personal(sheet,person),[sheet,person]);}
  else if(/^personal_/.test(k)){const record=JSON.parse(raw);validateMonthlyMarker(record);if(Object.hasOwn(record??{},marker)){const m=/^personal_(\d{4}-(?:0[1-9]|1[0-2]))_(tocchan|sae)$/.exec(k);assert(m);scopes.set(k,[m[1],m[2]]);}}
 }
 const heads=new Map();
 for(const [k,[sheet,person]] of scopes)heads.set(k,await monthlyDetailStatus(root,sheet,person,subtle));
 return heads;
}
export async function readMonthlyDetailLedger(root,sheet,person,subtle=globalThis.crypto?.subtle){
 const p=scope(sheet,person);let head=null,raw=null,revision=0,details={salary:null,bonus:null};
 for(const k of Object.keys(root).filter(k=>k.startsWith(p)).sort()){
  revision++;assert(k===key(sheet,person,revision),'給与・賞与履歴に欠落があります');
  raw=root[k];assert(typeof raw==='string'&&raw.length<10000);
  const {entry:e,details:checked}=validateMonthlyDetailLedgerEntry(k,raw);
  assert(e.previous===head);
  details=checked;head=await hash(raw,subtle);
 }
 return {head,raw,revision,details};
}
export async function monthlyDetailStatus(root,sheet,person,subtle=globalThis.crypto?.subtle){
 const h=await readMonthlyDetailLedger(root,sheet,person,subtle);
 const raw=root[personal(sheet,person)],record=raw==null?null:JSON.parse(raw);
 validateMonthlyMarker(record);const stored=readDetails(record,sheet),ref=record?.[marker];
 if(h.revision===0)return {head:h,record,states:Object.fromEntries(detailKinds.map(k=>[k,stored[k]||ref?'stale':'missing']))};
 const matches=ref&&ref.revision===h.revision&&ref.digest===h.head&&Object.keys(ref).length===2&&JSON.stringify(stored)===JSON.stringify(h.details);
 const states=Object.fromEntries(detailKinds.map(k=>[k,!matches?(stored[k]||h.details[k]?'stale':'missing'):!h.details[k]?'missing':detailsMatch(h.details[k],record,k)?'recorded':'stale']));
 return {head:h,record,states};
}
export async function planMonthlyDetailSave(root,sheet,person,{expectedPersonal,expectedHead,next,reconfirmStale=false},subtle=globalThis.crypto?.subtle){
 const p=personal(sheet,person),raw=root[p]??null,live=await monthlyDetailStatus(root,sheet,person,subtle);
 assert(raw===expectedPersonal&&live.head.head===expectedHead,'別端末の更新を検出しました');
 const locked=JSON.parse(root['tokuhara-locked-v1']??'[]');assert(Array.isArray(locked)&&!locked.includes(sheet),'締め済みの月は変更できません');
 assert(next&&typeof next==='object'&&Array.isArray(next.expenses) ,'個人費を取得できません');
 // Stale histories require a new explicit confirmation or removal by caller.
 // Only details/basis changes may create a new revision; expenses stay untouched.
 const before=live.record??{income:0,expenses:[]};
 const allowed=['income','grossIncome','bonus','grossBonus','payrollDetailsV1',marker];
 for(const k of new Set([...Object.keys(before),...Object.keys(next)]))
  if(!allowed.includes(k))assert(JSON.stringify(before[k])===JSON.stringify(next[k]),'給与編集で他の項目は変更できません');
 const details=readDetails(next,sheet);
 const stale=detailKinds.filter(k=>live.states[k]==='stale');
 assert(!stale.length||reconfirmStale===true,'旧版の内訳は明示的な再確認が必要です');
 if(stale.length){assert(stale.every(k=>details[k]===null),'旧版の内訳はまず取り消してください');for(const k of detailKinds.filter(k=>!stale.includes(k)))assert(JSON.stringify(details[k])===JSON.stringify(readDetails(before,sheet)[k]),'同時変更できません');for(const k of ['income','grossIncome','bonus','grossBonus'])assert(next[k]===before[k],'内訳取り消しと金額変更は分けてください');}
 validateDetailsTransition(before,next,sheet,{allowDetails:true,hasDetailPatch:true});
 for(const kind of detailKinds)if(details[kind])assert(detailsMatch(details[kind],next,kind),'内訳と金額の一致を確認してください');
 assert(JSON.stringify(next[marker])===JSON.stringify(before[marker]),'履歴参照を直接変更できません');
 const changed=JSON.stringify(details)!==JSON.stringify(readDetails(before,sheet));
 if(!changed&&!stale.length){const personalRaw=JSON.stringify(next);return {target:{...root,[p]:personalRaw},personalKey:p,ledgerKey:null,personalRaw,ledgerRaw:null};}
 const revision=live.head.revision+1,ledgerKey=key(sheet,person,revision);
 assert(!Object.hasOwn(root,ledgerKey));
 const ledgerRaw=JSON.stringify({schema:1,revision,previous:live.head.head,details});
 const digest=await hash(ledgerRaw,subtle);assert(sha.test(digest));
 const personalRaw=JSON.stringify({...next,[marker]:{revision,digest}});
 // Caller MUST use the ETag of this exact root for one PUT, then read back.
 // If result is ambiguous, never automatically retry.
 return {target:{...root,[p]:personalRaw,[ledgerKey]:ledgerRaw},personalKey:p,ledgerKey,personalRaw,ledgerRaw};
}
