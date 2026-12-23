// Prototype: atomic root-write plan only. No UI or public export.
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
export async function readMonthlyDetailLedger(root,sheet,person,subtle=globalThis.crypto?.subtle){
 const p=scope(sheet,person);let head=null,raw=null,revision=0,details={salary:null,bonus:null};
 for(const k of Object.keys(root).filter(k=>k.startsWith(p)).sort()){
  revision++;assert(k===key(sheet,person,revision),'給与・賞与履歴に欠落があります');
  raw=root[k];assert(typeof raw==='string'&&raw.length<10000);
  const e=JSON.parse(raw);
  assert(e&&Object.keys(e).length===4&&e.schema===1&&e.revision===revision&&e.previous===head&&Object.hasOwn(e,'details'));
  details=readDetails({payrollDetailsV1:e.details},sheet);head=await hash(raw,subtle);
 }
 return {head,raw,revision,details};
}
export async function monthlyDetailStatus(root,sheet,person,subtle=globalThis.crypto?.subtle){
 const h=await readMonthlyDetailLedger(root,sheet,person,subtle);
 const raw=root[personal(sheet,person)],record=raw==null?null:JSON.parse(raw);
 const stored=readDetails(record,sheet),ref=record?.[marker];
 if(h.revision===0)return {head:h,record,states:Object.fromEntries(detailKinds.map(k=>[k,stored[k]||ref?'stale':'missing']))};
 const matches=ref&&ref.revision===h.revision&&ref.digest===h.head&&Object.keys(ref).length===2&&JSON.stringify(stored)===JSON.stringify(h.details);
 const states=Object.fromEntries(detailKinds.map(k=>[k,!matches?'stale':!h.details[k]?'missing':detailsMatch(h.details[k],record,k)?'recorded':'stale']));
 return {head:h,record,states};
}
export async function planMonthlyDetailSave(root,sheet,person,{expectedPersonal,expectedHead,next,reconfirmStale=false},subtle=globalThis.crypto?.subtle){
 const p=personal(sheet,person),raw=root[p]??null,live=await monthlyDetailStatus(root,sheet,person,subtle);
 assert(raw===expectedPersonal&&live.head.head===expectedHead,'別端末の更新を検出しました');
 const locked=JSON.parse(root['tokuhara-locked-v1']??'[]');assert(Array.isArray(locked)&&!locked.includes(sheet),'締め済みの月は変更できません');
 assert(next&&typeof next==='object'&&Array.isArray(next.expenses)&&live.record,'個人費を取得できません');
 // Stale histories require a new explicit confirmation or removal by caller.
 // Only details/basis changes may create a new revision; expenses stay untouched.
 const allowed=['income','grossIncome','bonus','grossBonus','payrollDetailsV1',marker];
 for(const k of new Set([...Object.keys(live.record),...Object.keys(next)]))
  if(!allowed.includes(k))assert(JSON.stringify(live.record[k])===JSON.stringify(next[k]),'給与編集で他の項目は変更できません');
 const details=readDetails(next,sheet);
 assert(!detailKinds.some(k=>live.states[k]==='stale')||reconfirmStale===true,'旧版の内訳は明示的な再確認が必要です');
 validateDetailsTransition(live.record,next,sheet,{allowDetails:true,hasDetailPatch:true});
 for(const kind of detailKinds)if(details[kind])assert(detailsMatch(details[kind],next,kind),'内訳と金額の一致を確認してください');
 const revision=live.head.revision+1,ledgerKey=key(sheet,person,revision);
 assert(!Object.hasOwn(root,ledgerKey));
 const ledgerRaw=JSON.stringify({schema:1,revision,previous:live.head.head,details});
 const digest=await hash(ledgerRaw,subtle);assert(sha.test(digest));
 const personalRaw=JSON.stringify({...next,[marker]:{revision,digest}});
 // Caller MUST use the ETag of this exact root for one PUT, then read back.
 // If result is ambiguous, never automatically retry.
 return {target:{...root,[p]:personalRaw,[ledgerKey]:ledgerRaw},personalKey:p,ledgerKey,personalRaw,ledgerRaw};
}
