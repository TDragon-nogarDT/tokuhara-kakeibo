import {guardedLeafRead,guardedLeafPut} from "./payroll-feature.mjs";
// Non-month compare-and-swap save. Dependencies are supplied by the caller; no implicit retries.
export async function saveCloudRecord(key,value,{allowUnloaded=false,expectedEpoch}={},{tkRequireReadSession,tkWriteBaselineKey,tkCloudBaselines,tkCloudGetState,request,tokLocalCacheKey,writeCache}){
 const sessionUid=tkRequireReadSession();
 if(typeof value!=="string")throw Error("保存するデータの型が不正です");
 const identity=tkWriteBaselineKey(key);
 if(!identity)throw Error("ログインしていないため保存できません");
 const baselineExists=tkCloudBaselines.has(identity);
 const baseline=baselineExists?tkCloudBaselines.get(identity):null;
 const current=await tkCloudGetState(key);
 tkRequireReadSession(sessionUid);
 if(expectedEpoch!==undefined&&current.epoch!==expectedEpoch)throw Error("月締め確認後に別の保存が行われました。再読み込みしてください");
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

// A current-month close captures exactly the settings the user sees. Only the
// selected month's snapshots and the closure registry may be changed.
import {createVersionedMonth} from "./month-integrity.mjs";
import {recurringForMonth} from "./personal-recurring.mjs";
import {tkRestoreDeepEqual} from "./backup-integrity.mjs";
const CLOSE_KEY="tokuhara-locked-v1",MASTER_KEY="tokuhara-master-v2";
const closeKeys=month=>[MASTER_KEY,"tokuhara-month-"+month+"-v2","personal_"+month+"_tocchan","personal_"+month+"_sae",CLOSE_KEY];
const validMonth=month=>typeof month==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month);
const object=value=>value&&typeof value==="object"&&!Array.isArray(value);
function readObject(raw,empty){
 const value=raw===null?empty:JSON.parse(raw);
 if(!object(value))throw Error("月締め対象データの形式が不正です");
 return value;
}
export function planCurrentMonthClose(month,expected,at){
 if(!validMonth(month)||!expected||closeKeys(month).some(key=>!Object.hasOwn(expected,key)||!(expected[key]===null||typeof expected[key]==="string")))throw Error("月締めの読込みデータが不足しています");
 const [mk,jk,ak,bk,lk]=closeKeys(month),master=readObject(expected[mk]);
 const current=expected[lk]===null?[]:JSON.parse(expected[lk]);
 if(!Array.isArray(current)||current.some(m=>!validMonth(m))||current.includes(month))throw Error("月締め情報が変わりました。再読み込みしてください");
 const joint=readObject(expected[jk],{variableExpenses:[],fixedOverrides:{}});
 if(joint._masterSnapshot!=null&&!object(joint._masterSnapshot))throw Error("共同費の設定履歴が不正です");
 const snapshot={...joint._masterSnapshot};
 for(const key of ["fixedExpenses","subscriptions","savings"]){
  const rows=master[key]??[];
  if(!Array.isArray(rows))throw Error("固定費・貯蓄の設定形式が不正です");
  snapshot[key]=rows;
 }
 const advance=master.advanceTransfer;
 if(typeof advance!=="number"||!Number.isFinite(advance))throw Error("事前振込の設定形式が不正です");
 snapshot.advanceTransfer=advance;
 const changes={};
 if(!tkRestoreDeepEqual(joint._masterSnapshot,snapshot)){
  changes[jk]=JSON.stringify(createVersionedMonth(month,expected[jk],{...joint,_masterSnapshot:snapshot},at));
 }
 for(const [person,key] of [["tocchan",ak],["sae",bk]]){
  const record=readObject(expected[key],{income:0,expenses:[]});
  if(!Array.isArray(record.expenses)||record._recurringSnapshot!=null&&!Array.isArray(record._recurringSnapshot)||master.personalRecurring?.[person]!=null&&!Array.isArray(master.personalRecurring[person]))throw Error("個人費の設定形式が不正です");
  const recurring=recurringForMonth(master,person,month,null,month);
  if(!tkRestoreDeepEqual(record._recurringSnapshot,recurring))changes[key]=JSON.stringify({...record,_recurringSnapshot:recurring});
 }
 changes[lk]=JSON.stringify([...new Set([...current,month])].sort());
 return changes;
}
// Firebase's exact-next epoch rule is the atomic compare-and-swap at the
// household data root. All reads must share one epoch; no full-root overwrite.
export async function saveCurrentMonthClose({month,expected,uid,checkContext,currentMonth},{tkRequireReadSession,tkCloudGetState,request}){
 const guard=()=>{tkRequireReadSession(uid);checkContext();if(currentMonth()!==month)throw Error("実際の当月が変わりました。再読み込みしてください");};
 guard();
 const changes=planCurrentMonthClose(month,expected),keys=closeKeys(month);
 const states=await Promise.all(keys.map(key=>tkCloudGetState(key)));
 guard();
 const state=states.at(-1),epoch=state.epoch;
 if(!Number.isSafeInteger(epoch)||epoch<0||epoch>=Number.MAX_SAFE_INTEGER||!state.appCheck)throw Error("月締めの競合防止情報を取得できません");
 const root=new URL(state.url),suffix="/"+CLOSE_KEY+".json";
 if(!root.pathname.endsWith("/data"+suffix))throw Error("月締めの保存先が不正です");
 root.pathname=root.pathname.slice(0,-suffix.length)+".json";
 for(let i=0;i<keys.length;i++){
  const item=states[i],url=new URL(item.url),expectedPath=root.pathname.slice(0,-5)+"/"+keys[i]+".json";
  if(item.sessionUid!==uid||item.epoch!==epoch||item.raw!==expected[keys[i]]||url.origin!==root.origin||url.pathname!==expectedPath||!item.etag||!item.appCheck)throw Error("別端末でデータが変更されたか読込み状態が不明です。月締めせず再読み込みしてください");
 }
 guard();
 let response;
 try{response=await request(root.href,{method:"PATCH",headers:{"Content-Type":"application/json","X-Firebase-AppCheck":state.appCheck},body:JSON.stringify({...changes,_write_epoch_v1:epoch+1}),cache:"no-store"});}
 catch{throw Error("月締め通信が中断されました。反映済みの可能性があるため再送せず再読み込みしてください");}
 if(!response.ok)throw Error("月締めを確認できません (HTTP "+response.status+")。再送せず再読み込みしてください");
 // Never retry an uncertain write. Every changed leaf must be verified.
 try{
  tkRequireReadSession(uid);
  const written=Object.keys(changes),verified=await Promise.all(written.map(key=>tkCloudGetState(key)));
  tkRequireReadSession(uid);
  if(verified.some((item,i)=>item.sessionUid!==uid||item.raw!==changes[written[i]]||!Number.isSafeInteger(item.epoch)||item.epoch<epoch+1))throw Error("readback");
 }catch{throw Error("月締め後の照合ができません。反映済みの可能性があるため再送せず再読み込みしてください");}
 return changes;
}
