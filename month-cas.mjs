// Monthly conditional REST transport only; the caller owns validation and read-back.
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
  const response=await request(url,{method:"GET",headers,cache:"no-store"});
  if(!response.ok)throw Error("サーバーの月次データを検証できません（HTTP "+response.status+"）");
  const etag=response.headers.get("ETag");
  if(!etag)throw Error("競合防止用のETagを取得できません。保存を中止しました");
  const raw=await response.json();
  tkRequireReadSession(sessionUid);
  if(raw!==null&&typeof raw!=="string")throw Error("月次データ形式が不正です。保存を中止しました");
  return{month,raw,etag,url,appCheck,sessionUid};
}
export async function putMonthCasState(state,nextRaw,{tkRequireReadSession,request}){
  const headers={"Content-Type":"application/json","if-match":state.etag};
  if(!state.appCheck)throw Error("アプリ認証（App Check）がありません。保存を中止しました");headers["X-Firebase-AppCheck"]=state.appCheck;
  if(!state.sessionUid)throw Error("月次保存の認証状態がありません");
  tkRequireReadSession(state.sessionUid);
  const response=await request(state.url,{method:"PUT",headers,body:JSON.stringify(nextRaw),cache:"no-store"});
  if(response.status===412)throw Error("別端末で月次データが更新されました。再読み込みしてから操作してください");
  if(!response.ok)throw Error("月次データの保存に失敗しました（HTTP "+response.status+"）");
  tkRequireReadSession(state.sessionUid);
}

