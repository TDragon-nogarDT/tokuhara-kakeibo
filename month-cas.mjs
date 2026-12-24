import {guardedLeafRead,guardedLeafPut} from "./payroll-feature.mjs";
// Monthly conditional REST transport and verified write outcome journal; caller owns validation and UI.
export async function readMonthCasState(month,{tkRequireReadSession,isOffline,getAuthTok,getAppCheckTok,monthUrl,request}){
  const sessionUid=tkRequireReadSession();
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error("月の形式が不正です");
  if(isOffline())throw Error("オンライン接続が必要です");
  const token=await getAuthTok();
  if(!token)throw Error("認証情報を取得できません。ログインし直してください");
  const url=monthUrl(month,token);
  const appCheck=await getAppCheckTok();
  tkRequireReadSession(sessionUid);
  const headers={"X-Firebase-ETag":"true"};
  if(!appCheck)throw Error("アプリ認証（App Check）を取得できません。通信を中止しました。再読み込みしてください");headers["X-Firebase-AppCheck"]=appCheck;
  const {response,epoch}=await guardedLeafRead(url,{method:"GET",headers,cache:"no-store"},{request,checkSession:()=>tkRequireReadSession(sessionUid)});
  if(!response.ok)throw Error("サーバーの月次データを検証できません（HTTP "+response.status+"）");
  const etag=response.headers.get("ETag");
  if(!etag)throw Error("競合防止用のETagを取得できません。保存を中止しました");
  const raw=await response.json();
  tkRequireReadSession(sessionUid);
  if(raw!==null&&typeof raw!=="string")throw Error("月次データ形式が不正です。保存を中止しました");
  return{month,raw,etag,url,appCheck,sessionUid,epoch};
}
export async function putMonthCasState(state,nextRaw,{tkRequireReadSession,request}){
  const headers={"Content-Type":"application/json","if-match":state.etag};
  if(!state.appCheck)throw Error("アプリ認証（App Check）がありません。保存を中止しました");headers["X-Firebase-AppCheck"]=state.appCheck;
  if(!state.sessionUid)throw Error("月次保存の認証状態がありません");
  tkRequireReadSession(state.sessionUid);
  const response=await guardedLeafPut(state,nextRaw,{request,checkSession:()=>tkRequireReadSession(state.sessionUid)});
  if([401,403,412].includes(response.status))throw monthSaveError("failed","別端末で月次データが更新されました。再読み込みしてから操作してください");
  if(!response.ok)throw Error("月次データの保存に失敗しました（HTTP "+response.status+"）");
  tkRequireReadSession(state.sessionUid);
}

// The journal contains only a scoped month and a random attempt ID, never financial data.
// Keep markers across reload/sign-out. Clearing cache is not evidence of a failed write.
const pendingPrefix=(uid,month)=>{
  if(!uid||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error("保存確認の対象が不正です");
  return "tk_month_pending_v1:"+encodeURIComponent(uid)+":"+month+":";
};
export function monthSaveMarkers(storage,uid,month){
  const prefix=pendingPrefix(uid,month),keys=[];
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(key&&key.startsWith(prefix))keys.push(key);
  }
  return keys.sort();
}
export const MONTH_SAVE_UNKNOWN="共同費の保存結果が未確定です。二重登録を防ぐため再保存を停止しました。画面を再読み込みし、最新の明細を確認してから保存制限を解除してください。";
function beginMonthSave(storage,uid,month,makeId){
  if(monthSaveMarkers(storage,uid,month).length)throw monthSaveError("unknown",MONTH_SAVE_UNKNOWN);
  let marker;
  try{
    marker=pendingPrefix(uid,month)+makeId();
    storage.setItem(marker,"1");
    if(storage.getItem(marker)!=="1")throw Error("marker missing");
  }catch{throw monthSaveError("failed","保存確認記録を作成できません。端末の保存領域を確認してください。共同費の書き込みは中止しました")}

  if(monthSaveMarkers(storage,uid,month).some(key=>key!==marker)){
    finishMonthSave(storage,marker);
    throw monthSaveError("unknown",MONTH_SAVE_UNKNOWN);
  }
  return marker;
}
export function finishMonthSave(storage,marker){
  try{storage.removeItem(marker);return storage.getItem(marker)===null}catch{return false}
}
export function acknowledgeMonthSaveMarkers(storage,uid,month,expected){
  // Only release the exact records the user reviewed, never a newly started write.
  const current=monthSaveMarkers(storage,uid,month);
  if(JSON.stringify(current)!==JSON.stringify(expected))throw Error("保存確認状態が変わりました。もう一度確認してください");
  for(const marker of current)if(!finishMonthSave(storage,marker))throw Error("保存制限を解除できませんでした");
}
function monthSaveError(outcome,message){
  return Object.assign(Error(message),{monthSaveOutcome:outcome});
}
export async function saveVerifiedMonthCasState(state,nextRaw,{storage,makeId,tkRequireReadSession,put,read}){
  tkRequireReadSession(state.sessionUid);
  // Fail closed if the journal cannot be persisted. No PUT has been attempted.
  const marker=beginMonthSave(storage,state.sessionUid,state.month,makeId);
  try{
    await put(state,nextRaw);
  }catch(err){
    if(err?.monthSaveOutcome==="failed"){
      finishMonthSave(storage,marker);
      throw err;
    }
    // A rejected fetch, HTTP 5xx or lost acknowledgement may have committed.
    // Only a fresh authorized read proving the exact result can report success.
  }
  try{
    tkRequireReadSession(state.sessionUid);
    const verified=await read(state.month);
    tkRequireReadSession(state.sessionUid);
    if(verified.raw!==nextRaw||verified.sessionUid!==state.sessionUid||verified.month!==state.month)throw Error("読戻し不一致");
    return {verified,marker};
  }catch{
    // Do not clear the marker or retry the PUT even if the old raw is returned.
    throw monthSaveError("unknown",MONTH_SAVE_UNKNOWN);
  }
}
