import {isMonthlyDetailLedgerKey,validateMonthlyDetailLedgerEntry,validateAllMonthlyDetailLedgers} from './monthly-detail-ledger.mjs';
import {reviewDetailRestore} from "./payroll-details.mjs";
// Shared annual schema used by JSON backup, encrypted backups and restore preview.
import {parseAnnual,people} from './annual-core.mjs';
import {isAnnualLedgerKey,validateAnnualLedgerEntry,validateAllAnnualLedgers} from './annual-revision-ledger.mjs';
const prefix='tokuhara-income-tax-';
const isLegacyAnnualKey=key=>typeof key==='string'&&key.startsWith(prefix);
export function isAnnualKey(key){return isLegacyAnnualKey(key)||isAnnualLedgerKey(key)||isMonthlyDetailLedgerKey(key);}
export {validateAllAnnualLedgers,validateAllMonthlyDetailLedgers};
export function validateAnnualEntry(key,raw){
 if(isMonthlyDetailLedgerKey(key))return validateMonthlyDetailLedgerEntry(key,raw).entry;
 if(isAnnualLedgerKey(key))return validateAnnualLedgerEntry(key,raw).record;
 if(!isLegacyAnnualKey(key))return null;
 const m=/^tokuhara-income-tax-(\d{4})-(tocchan|sae)-v1$/.exec(key);
 if(!m||typeof raw!=='string')throw Error('源泉徴収票の保存キーまたは形式が不正です');
 try{const r=parseAnnual(raw,Number(m[1]),m[2]);if(r.revision<1)throw Error("revision");return r;}catch{throw Error('源泉徴収票の年・人物・保存形式が不正です: '+key);}
}
function entries(data){
 return Object.keys(data).filter(isLegacyAnnualKey).sort().map(key=>[key,data[key],validateAnnualEntry(key,data[key])]);
}
// Expose counts and revisions only. Do not add amounts, file names, or source
// document data to logs, restore metadata, or the on-screen summary.
export async function annualRestoreReview(current,incoming,sessionUid,subtle=globalThis.crypto?.subtle){
 if(!sessionUid||!subtle)throw Error('年次データの復元確認を実行できません');
 const oldDetails=await validateAllMonthlyDetailLedgers(current,subtle);
 await validateAllMonthlyDetailLedgers(incoming,subtle);
 for(const k of Object.keys(incoming).filter(isMonthlyDetailLedgerKey))if(Object.hasOwn(current,k)&&current[k]!==incoming[k])throw Error('給与・賞与履歴の同じ版に異なる内容があります');
 const mergedDetails=await validateAllMonthlyDetailLedgers({...current,...incoming},subtle);
 const omitLedgerScopes=data=>Object.fromEntries(Object.entries(data).filter(([k])=>!mergedDetails.has(k)));
 const detailReview=reviewDetailRestore(omitLedgerScopes(current),omitLedgerScopes(incoming));
 let staleCount=0;
 for(const [key,status] of mergedDetails){
  const old=oldDetails.get(key);
  for(const kind of ['salary','bonus']){
   const state=status.states[kind],changed=current[key]!==({...current,...incoming})[key]||old?.head.head!==status.head.head;
   if(state==='stale')staleCount++;
   if(state!=='missing')detailReview.summary.records++;
   if(changed&&state!=='missing'){detailReview.summary.changed++;detailReview.summary.rows.push({key,kind,changed:true,rollback:false,stale:state==='stale'});}
  }
 }
 detailReview.before.push(...Object.entries(current).filter(([k])=>isMonthlyDetailLedgerKey(k)||mergedDetails.has(k)).sort(([a],[b])=>a<b?-1:a>b?1:0));
 const before=entries(current),after=entries(incoming),byKey=new Map(before.map(e=>[e[0],e]));
 const afterKeys=new Set(after.map(e=>e[0]));
 for(const [key] of before)if(!afterKeys.has(key))throw Error('バックアップに既存の源泉徴収票の記録がありません。現在の記録を失わないため復元を中止しました: '+key);
 const rows=after.map(([key,raw,r])=>{
  const prior=byKey.get(key);return {year:r.year,person:r.person,beforeRevision:prior?.[2].revision??null,afterRevision:r.revision,
   beforeSlips:prior?.[2].slips.length??0,afterSlips:r.slips.length,changed:prior?.[1]!==raw,rollback:!!prior&&r.revision<prior[2].revision};
 });
 const oldLedgers=await validateAllAnnualLedgers(current,subtle);
 await validateAllAnnualLedgers(incoming,subtle);
 for(const key of Object.keys(incoming).filter(isAnnualLedgerKey)){
  if(Object.hasOwn(current,key)&&current[key]!==incoming[key])throw Error('年次履歴の同じ版に異なる内容があります');
 }
 const merged=await validateAllAnnualLedgers({...current,...incoming},subtle);
 for(const [scope,head] of merged){
  const prior=oldLedgers.get(scope),r=head.record;
  rows.push({year:r.year,person:r.person,beforeRevision:prior?.record.revision??null,afterRevision:r.revision,
   beforeSlips:prior?.record.slips.length??0,afterSlips:r.slips.length,changed:prior?.raw!==head.raw,rollback:false});
 }
 rows.sort((a,b)=>b.year-a.year||people.indexOf(a.person)-people.indexOf(b.person));
 const hash=await subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([sessionUid,detailReview.before,[...before.map(([k,r])=>[k,r]),...Object.entries(current).filter(([k])=>isAnnualLedgerKey(k)).sort(([a],[b])=>a<b?-1:a>b?1:0)],Object.entries(incoming).sort(([a],[b])=>a<b?-1:a>b?1:0)])));
 const token=Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,'0')).join('');
 return {token,summary:{detailStale:staleCount,detailRecords:detailReview.summary.records,detailChanged:detailReview.summary.changed,detailRollback:detailReview.summary.rollback,detailRows:detailReview.summary.rows,records:rows.length,slips:rows.reduce((n,r)=>n+r.afterSlips,0),changed:rows.filter(r=>r.changed).length,rollback:rows.filter(r=>r.rollback).length,rows}};
}
export function requireAnnualPreview(review,expectedToken){
 if(typeof expectedToken!=='string'||!(/^[a-f0-9]{64}$/.test(expectedToken))||review.token!==expectedToken)
  throw Error('年次・控除内訳の復元確認後にデータまたは認証が変わりました。復元テストをやり直してください。');
}
