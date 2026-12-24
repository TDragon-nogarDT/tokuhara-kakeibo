// Offline, admin-reviewed recovery planner. Never performs network I/O.
// A trusted earlier full household snapshot authenticates existing anchors,
// not a user-exported backup (which intentionally omits the index).
import {HISTORY_ANCHORS,isHistoryKey,validateHistoryAnchors} from './history-anchors.mjs';
import {WRITE_EPOCH,requireWriteEpoch,prepareEpochWrite} from './write-epoch-prototype.mjs';
import {validateAllAnnualLedgers,validateAllMonthlyDetailLedgers} from './annual-backup.mjs';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const check=(x,m)=>{if(!x)throw Error(m);};
const canonical=x=>Array.isArray(x)?x.map(canonical):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),n=>n.toString(16).padStart(2,'0')).join('');
const fingerprint=x=>sha(JSON.stringify(canonical(x)));
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const index=f=>Object.hasOwn(f,HISTORY_ANCHORS)?f[HISTORY_ANCHORS]:{};
async function verify(f){
 check(obj(f)&&obj(f.data)&&typeof f.data['tokuhara-master-v2']==='string','家計スナップショットが不正です');
 check(obj(JSON.parse(f.data['tokuhara-master-v2'])),'マスターが不正です');
 await validateHistoryAnchors(f.data,index(f));
 await validateAllAnnualLedgers(f.data);
 await validateAllMonthlyDetailLedgers(f.data);
}
export async function planGuardedRecovery(current,backup){
 await verify(backup);
 check(obj(current)&&obj(current.data),'現在の家計データが不正です');
 const epoch=requireWriteEpoch(current.data);
 check(epoch>=requireWriteEpoch(backup.data),'書込世代が逆行しています');
 const live=index(current),archived=index(backup);
 check(obj(live),'照合索引が不正です');
 for(const [k,a] of Object.entries(archived))
  check(Object.hasOwn(live,k)&&same(live[k],a),'過去の照合索引が欠落または変更されています');
 for(const k of Object.keys(current.data).filter(isHistoryKey))
  check(Object.hasOwn(live,k),'未照合の履歴があります');
 const target=structuredClone(current),patch={};
 for(const [k,a] of Object.entries(live)){
  check(isHistoryKey(k)&&obj(a)&&Object.keys(a).length===2&&Number.isSafeInteger(a.generation)&&a.generation>=1&&a.generation<=epoch&&typeof a.digest==='string'&&/^[a-f0-9]{64}$/.test(a.digest),'照合索引が不正です');
  if(typeof current.data[k]==='string'&&await sha(current.data[k])===a.digest)continue;
  check(Object.hasOwn(archived,k)&&same(a,archived[k]),'一致する信頼済み履歴がありません');
  target.data[k]=backup.data[k];
  patch['data/'+k]=backup.data[k];
 }
 if(Object.keys(patch).length){
  target.data=prepareEpochWrite(current.data,target.data);
  patch['data/'+WRITE_EPOCH]=target.data[WRITE_EPOCH];
 }
 await verify(target);
 return {before:await fingerprint(current),trusted:await fingerprint(backup),after:await fingerprint(target),patch};
}
// Recompute immediately before applying under an independently verified
// write freeze, then check the post-write snapshot. No automatic apply.
export async function verifyRecoveryPlan(current,backup,plan){
 const actual=await planGuardedRecovery(current,backup);
 check(same(actual,plan),'復旧計画作成後にデータが変更されました');
 return structuredClone(actual.patch);
}
export async function verifyRecoveredSnapshot(current,plan){
 await verify(current);
 check(await fingerprint(current)===plan.after,'復旧後のスナップショットが一致しません');
}
