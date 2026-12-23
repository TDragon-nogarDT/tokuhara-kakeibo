// Shared guarded transport. Invoke only in a release explicitly matched to
// generation-enforcing Firebase Rules. Never fall back to an unguarded write.
import {WRITE_EPOCH} from './write-epoch-prototype.mjs';
import {isHistoryKey,putAnchoredAnnualLeaf} from './history-anchors.mjs';
function paths(leafUrl){
 const url=new URL(leafUrl);
 const match=url.pathname.match(/^(.*\/data)\/([^/]+)\.json$/);
 if(!match)throw Error('保存先の形式を確認できません');
 const key=decodeURIComponent(match[2]);
 if(!/^[A-Za-z0-9_-]+$/.test(key)||key===WRITE_EPOCH)throw Error('保存対象が不正です');
 const root=new URL(url);root.pathname=match[1]+'.json';
 const epoch=new URL(url);epoch.pathname=match[1]+'/'+WRITE_EPOCH+'.json';
 return {root:root.href,epoch:epoch.href,key};
}
function valid(n){return Number.isSafeInteger(n)&&n>=0&&n<Number.MAX_SAFE_INTEGER;}
export async function guardedLeafRead(url,options,{request,checkSession}){
 const {epoch}=paths(url);
 const generation=async()=>{
  checkSession();
  const r=await request(epoch,{method:'GET',headers:{'X-Firebase-AppCheck':options.headers['X-Firebase-AppCheck']},cache:'no-store'});
  if(!r.ok)throw Error('同期世代を取得できません');
  const n=await r.json();checkSession();
  if(!valid(n))throw Error('書込保護が未初期化です。保存を中止します');
  return n;
 };
 const before=await generation();
 const response=await request(url,options);
 const after=await generation();
 if(before!==after)throw Error('別端末の更新が検出されました。再読み込みしてください');
 return {response,epoch:before};
}
export async function guardedLeafPut(state,nextRaw,{request,checkSession}){
 if(!valid(state.epoch)||!state.etag||!state.appCheck||typeof nextRaw!=='string')throw Error('保存の前提条件を確認できません');
 const {root,key}=paths(state.url);
 if(isHistoryKey(key))return putAnchoredAnnualLeaf(root,key,state,nextRaw,{request,checkSession});
 checkSession();
 // Rules enforce exact +1 atomically. PATCH deliberately does NOT use an
 // If-Match header (unsupported by RTDB); stale generation is denied.
 return request(root,{method:'PATCH',headers:{'Content-Type':'application/json','X-Firebase-AppCheck':state.appCheck},body:JSON.stringify({[key]:nextRaw,[WRITE_EPOCH]:state.epoch+1}),cache:'no-store'});
}
