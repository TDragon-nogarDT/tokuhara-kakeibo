// Immutable checksum index only: do not duplicate income, withholding, PDFs
// or other financial contents into the separate write-once collection.
import {WRITE_EPOCH,requireWriteEpoch,prepareEpochWrite} from './write-epoch-prototype.mjs';
import {isAnnualLedgerKey,validateAnnualLedgerEntry} from './annual-revision-ledger.mjs';
import {isMonthlyDetailLedgerKey,validateMonthlyDetailLedgerEntry} from './monthly-detail-ledger.mjs';
export const HISTORY_ANCHORS='payroll_history_anchor_v1';
const sha=/^[a-f0-9]{64}$/;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export const isHistoryKey=k=>isAnnualLedgerKey(k)||isMonthlyDetailLedgerKey(k);
function validateEntry(key,raw){
 if(isAnnualLedgerKey(key))validateAnnualLedgerEntry(key,raw);
 else if(isMonthlyDetailLedgerKey(key))validateMonthlyDetailLedgerEntry(key,raw);
 else throw Error('履歴キーが不正です');
}
const digest=async(raw)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),n=>n.toString(16).padStart(2,'0')).join('');
function paths(url){
 const root=new URL(url);
 const m=root.pathname.match(/^(.*)\/data\.json$/);
 if(!m)throw Error('履歴保護の保存先が不正です');
 const at=part=>{const u=new URL(root);u.pathname=m[1]+part;return u.href;};
 return {parent:at('.json'),index:at('/'+HISTORY_ANCHORS+'.json'),epoch:at('/data/'+WRITE_EPOCH+'.json')};
}
function headers(appCheck){
 if(!appCheck)throw Error('アプリ認証を確認できません');
 return {'X-Firebase-AppCheck':appCheck};
}
export async function validateHistoryAnchors(data,anchors){
 const epoch=requireWriteEpoch(data);const list=anchors===null?{}:anchors;
 if(!obj(list))throw Error('履歴の照合索引が不正です');
 const keys=Object.keys(data).filter(isHistoryKey).sort(),indexed=Object.keys(list).sort();
 if(JSON.stringify(keys)!==JSON.stringify(indexed))throw Error('給与・年次履歴の欠落または未照合の履歴を検出しました。復元・登録を中止します');
 for(const key of keys){
  validateEntry(key,data[key]);
  const a=list[key];
  if(!obj(a)||Object.keys(a).length!==2||!Number.isSafeInteger(a.generation)||a.generation<1||a.generation>epoch||typeof a.digest!=='string'||!sha.test(a.digest)||a.digest!==await digest(data[key]))throw Error('給与・年次履歴の照合値が一致しません。復元・登録を中止します');
 }
}
export async function verifyHistoryRoot(url,data,{request,appCheck,checkSession}){
 const epoch=requireWriteEpoch(data),{index,epoch:epochUrl}=paths(url);
 const get=async u=>{
  checkSession();const r=await request(u,{method:'GET',headers:headers(appCheck),cache:'no-store'});
  if(!r.ok)throw Error('履歴の照合情報を取得できません');const value=await r.json();checkSession();return value;
 };
 const anchors=await get(index),after=await get(epochUrl);
 if(after!==epoch)throw Error('別端末の更新が検出されました。再読み込みしてください');
 await validateHistoryAnchors(data,anchors);checkSession();
}
// A verified root snapshot is the source of a root plan. Existing history is
// never rewritten/deleted; newly restored or registered revisions may append.
export async function planAnchoredRoot(current,planned){
 const target=prepareEpochWrite(current,planned),generation=target[WRITE_EPOCH];
 for(const key of Object.keys(current).filter(isHistoryKey))
  if(target[key]!==current[key])throw Error('既存の履歴を変更・削除できません');
 const entries={};
 for(const key of Object.keys(target).filter(isHistoryKey)){
  if(Object.hasOwn(current,key))continue;
  validateEntry(key,target[key]);entries[key]={generation,digest:await digest(target[key])};
 }
 return {target,entries};
}
function patchBody(delta,entries){
 const patch={};
 for(const [key,value] of Object.entries(delta)){
  if(!/^[A-Za-z0-9_-]+$/.test(key))throw Error('書込キーが不正です');
  patch['data/'+key]=value;
 }
 for(const [key,a] of Object.entries(entries))patch[HISTORY_ANCHORS+'/'+key]=a;
 return patch;
}
export async function putAnchoredRoot(url,current,plan,{request,appCheck,etag,checkSession}){
 if(!etag||plan.target[WRITE_EPOCH]!==requireWriteEpoch(current)+1)throw Error('保存前の確認情報がありません');
 const common={headers:{...headers(appCheck),'Content-Type':'application/json'},cache:'no-store'};
 if(!Object.keys(plan.entries).length){
  checkSession();return request(url,{...common,method:'PUT',headers:{...common.headers,'if-match':etag},body:JSON.stringify(plan.target)});
 }
 // One multi-location PATCH; the server's generation rule rejects races.
 // No parent-level write grant and no unsupported PATCH If-Match header.
 const delta={};
 for(const key of new Set([...Object.keys(current),...Object.keys(plan.target)])){
  if(current[key]!==plan.target[key])delta[key]=Object.hasOwn(plan.target,key)?plan.target[key]:null;
 }
 const body=patchBody(delta,plan.entries);checkSession();
 return request(paths(url).parent,{...common,method:'PATCH',body:JSON.stringify(body)});
}
export async function putAnchoredAnnualLeaf(root,key,state,raw,{request,checkSession}){
 if(!isAnnualLedgerKey(key)||state.raw!==null)throw Error('履歴への追記以外の個別書込はできません');
 validateEntry(key,raw);
 checkSession();
 const response=await request(root,{method:'GET',headers:headers(state.appCheck),cache:'no-store'});
 if(!response.ok)throw Error('保存前の履歴を取得できません');
 const current=await response.json();checkSession();
 if(requireWriteEpoch(current)!==state.epoch||Object.hasOwn(current,key))throw Error('別端末の更新が検出されました。再読み込みしてください');
 await verifyHistoryRoot(root,current,{request,appCheck:state.appCheck,checkSession});
 const generation=state.epoch+1,a={generation,digest:await digest(raw)};
 const body=patchBody({[WRITE_EPOCH]:generation,[key]:raw},{[key]:a});
 checkSession();
 return request(paths(root).parent,{method:'PATCH',headers:{...headers(state.appCheck),'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
}
