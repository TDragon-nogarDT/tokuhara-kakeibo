import {guardedLeafRead,guardedLeafPut} from "./payroll-feature.mjs";
// Protected read paths only. All Firebase, authentication and storage dependencies are supplied by the caller.
export async function readCloudState(key,{tkRequireReadSession,isOffline,getAuthTok,getAppCheckTok,tkCloudPathUrl,request}){
 const sessionUid=tkRequireReadSession();
 if(isOffline())throw Error("オフライン中のため保存できません。接続後に再読み込みしてください");
 const token=await getAuthTok();if(!token)throw Error("ログインが必要です。再認証してください");
 const appCheck=await getAppCheckTok(),url=tkCloudPathUrl(key,token);
 tkRequireReadSession(sessionUid);
 const headers={"X-Firebase-ETag":"true"};if(!appCheck)throw Error("アプリ認証（App Check）を取得できません。通信を中止しました。再読み込みしてください");headers["X-Firebase-AppCheck"]=appCheck;
 const {response,epoch}=await guardedLeafRead(url,{method:"GET",headers,cache:"no-store"},{request,checkSession:()=>tkRequireReadSession(sessionUid)});
 if(!response.ok)throw Error(`最新データ取得失敗 (HTTP ${response.status})`);
 const etag=response.headers.get("ETag");if(!etag)throw Error("競合防止用ETagが取得できません");
 const raw=await response.json();tkRequireReadSession(sessionUid);if(raw!==null&&typeof raw!=="string")throw Error("クラウド上の保存形式が不正です");
 return {raw,etag,url,appCheck,sessionUid,epoch};
}

export async function readHouseholdRecord(key,{tkRequireReadSession,getDb,tokLocalCacheKey,readSnapshot,tkSetWriteBaseline,writeCache,readCache,isOffline}){
 const sessionUid=tkRequireReadSession();
 const db=getDb(),localKey=tokLocalCacheKey(key),startedOffline=isOffline();
 if(db){try{
   const snapshot=await readSnapshot(db,key);
   tkRequireReadSession(sessionUid);
   const value=snapshot.exists()?snapshot.val():null;
   if(value!==null&&typeof value!=="string")throw Error("クラウド形式が不正です");
   // An SDK snapshot may come from its internal cache while disconnected.
   // A reconnect during that read cannot promote it to a verified write baseline.
   if(startedOffline||isOffline()){
    if(value!==null)return {value,offline:true};
   }else{
    tkSetWriteBaseline(key,value);
    if(value!==null){writeCache(localKey,key,value);return {value};}
    return null;
   }
  }catch(error){tkRequireReadSession(sessionUid);if(!startedOffline&&!isOffline())throw error;}
 }
 tkRequireReadSession(sessionUid);
 const local=readCache(localKey);
 return local!==null?{value:local,offline:true}:null;
}

// Never build financial snapshots from a missing or malformed settings record.
export function parseHouseholdMaster(record){
 if(!record||typeof record.value!=="string")throw Error("保存済みのマスター設定を取得できません");
 const master=JSON.parse(record.value);
 if(!master||typeof master!=="object"||Array.isArray(master)||
 !["fixedExpenses","subscriptions","savings"].every(key=>Array.isArray(master[key]))||
 typeof master.advanceTransfer!=="number"||!Number.isFinite(master.advanceTransfer))
  throw Error("マスター設定の形式が不正です");
 return master;
}

// Run bounded waves; cancellation prevents starting any further waves.
export async function readInBatches(items,limit,read,isActive=()=>true){
 if(!Number.isInteger(limit)||limit<1||limit>4)throw Error("Invalid read concurrency");
 const results=[];
 for(let offset=0;offset<items.length;offset+=limit){
  if(!isActive())return null;
  results.push(...await Promise.all(items.slice(offset,offset+limit).map(read)));
 }
 return isActive()?results:null;
}
