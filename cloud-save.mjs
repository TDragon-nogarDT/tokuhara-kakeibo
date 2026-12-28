import {guardedLeafRead,guardedLeafPut} from "./payroll-feature.mjs";
// Non-month compare-and-swap save. Dependencies are supplied by the caller; no implicit retries.
export async function saveCloudRecord(key,value,{allowUnloaded=false}={},{tkRequireReadSession,tkWriteBaselineKey,tkCloudBaselines,tkCloudGetState,request,tokLocalCacheKey,writeCache}){
 const sessionUid=tkRequireReadSession();
 if(typeof value!=="string")throw Error("保存するデータの型が不正です");
 const identity=tkWriteBaselineKey(key);
 if(!identity)throw Error("ログインしていないため保存できません");
 const baselineExists=tkCloudBaselines.has(identity);
 const baseline=baselineExists?tkCloudBaselines.get(identity):null;
 const current=await tkCloudGetState(key);
 tkRequireReadSession(sessionUid);
 if(!baselineExists&&current.raw!==null&&!allowUnloaded)throw Error("編集前のデータを安全に読み込めていません。画面を再読み込みしてください");
 if(baselineExists&&current.raw!==baseline)throw Error("別端末でデータが更新されています。保存せず再読み込みしてください");
 const headers={"Content-Type":"application/json","if-match":current.etag};
 if(!current.appCheck)throw Error("アプリ認証（App Check）がありません。保存を中止しました");headers["X-Firebase-AppCheck"]=current.appCheck;
 if(current.sessionUid!==sessionUid)throw Error("保存前の認証状態が一致しません");
 let response;
 try{response=await guardedLeafPut(current,value,{request,checkSession:()=>tkRequireReadSession(sessionUid)});}
 catch(error){throw Error("保存通信が中断されました。サーバーへ反映済みの可能性があります。再送せず画面を再読み込みして確認してください");}
 if(response.status===412)throw Error("同時編集による競合を検出しました。保存していません");
 if(!response.ok)throw Error(`クラウド保存失敗 (HTTP ${response.status})`);
 // An ambiguous read-back failure is NOT treated as a confirmed failure (no blind retry).
 tkRequireReadSession(sessionUid);
 const verified=await tkCloudGetState(key);
 tkRequireReadSession(sessionUid);
 if(verified.raw!==value)throw Error("保存後の検証に失敗しました。二重登録を防ぐため再試行せず画面を再読み込みしてください");
 tkCloudBaselines.set(identity,value);
 const localKey=tokLocalCacheKey(key);
 writeCache(localKey,key,value);
 return {key,value,fbOk:true};
}
