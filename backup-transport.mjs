import {requireWriteEpoch,householdData} from "./payroll-feature.mjs";
import {verifyHistoryRoot,planAnchoredRoot,putAnchoredRoot} from "./payroll-feature.mjs";
import {annualRestoreReview,requireAnnualPreview,validateAllAnnualLedgers,validateAllMonthlyDetailLedgers} from "./payroll-feature.mjs";
// Household-root backup and atomic restore transport. No credentials or storage are owned by this module.
export async function exportBackupSnapshot(meta={}, {tkRequireReadSession,isOffline,getAuthTok,getAppCheckTok,rootUrl,request,tkValidateBackupData}){
 const sessionUid=tkRequireReadSession();
 if(isOffline())throw Error("オフラインでは完全なバックアップを保証できません");
 const token=await getAuthTok();if(!token)throw Error("認証できません");
 const appCheck=await getAppCheckTok();tkRequireReadSession(sessionUid);
 if(!appCheck)throw Error("アプリ認証（App Check）を取得できません");
 const url=rootUrl(token);
 const response=await request(url,{method:"GET",headers:{"X-Firebase-AppCheck":appCheck,"X-Firebase-ETag":"true"},cache:"no-store"});
 if(!response.ok)throw Error("バックアップ元の取得に失敗 (HTTP "+response.status+")");
 if(!response.headers.get("ETag"))throw Error("バックアップ元のETagがありません");
 const data=await response.json();tkRequireReadSession(sessionUid);
 if(!data||typeof data!=="object"||Array.isArray(data))throw Error("家計データが存在しないか形式が不正です");
 // This operational probe is not household data. Never import it from a file.
 // Restore retains its live value via current.data, protected by the root ETag.
 await verifyHistoryRoot(url,data,{request,appCheck,checkSession:()=>tkRequireReadSession(sessionUid)});const household=householdData(data);
 tkValidateBackupData(household);
 await validateAllAnnualLedgers(household);await validateAllMonthlyDetailLedgers(household);tkRequireReadSession(sessionUid);
 return {...household,schemaVersion:1,_version:2,_date:new Date().toISOString(),...(meta._autoBackupBefore?{_autoBackupBefore:true}:{})};
}
export async function prepareRestoreBackup(backup,{tkRequireReadSession,getAuthTok,getAppCheckTok,rootUrl,request,tkValidateBackupData,expectedAnnualPreview=null}){
 const sessionUid=tkRequireReadSession();
 if(!backup||typeof backup!=="object"||Array.isArray(backup)||backup.schemaVersion!==1||backup._addonBackupStatus)throw Error("バックアップ形式が不正または不完全です");
 const incoming=Object.fromEntries(Object.entries(backup).filter(([key])=>!key.startsWith("_")&&key!=="schemaVersion"));
 tkValidateBackupData(incoming);
 const token=await getAuthTok();if(!token)throw Error("認証できません");
 const appCheck=await getAppCheckTok();const url=rootUrl(token);
 async function readRoot(){tkRequireReadSession(sessionUid);const headers={"X-Firebase-ETag":"true"};if(!appCheck)throw Error("アプリ認証（App Check）を取得できません。通信を中止しました。再読み込みしてください");headers["X-Firebase-AppCheck"]=appCheck;
  const r=await request(url,{headers,cache:"no-store"});if(!r.ok)throw Error("復元前のクラウド取得に失敗 (HTTP "+r.status+")");
  const etag=r.headers.get("ETag");if(!etag)throw Error("復元用ETagを取得できません");
  const data=await r.json();tkRequireReadSession(sessionUid);if(!data||typeof data!=="object"||Array.isArray(data))throw Error("クラウドデータが不正です");requireWriteEpoch(data);await verifyHistoryRoot(url,data,{request,appCheck,checkSession:()=>tkRequireReadSession(sessionUid)});return {etag,data};}
 const current=await readRoot();
 tkRequireReadSession(sessionUid);
 // Never turn a partial backup into a mixed-month restoration.
 const required=Object.keys(current.data).filter(k=>/^tokuhara-month-|^personal_|^tokuhara-asset-|^tokuhara-(locked-v1|events-v1|life-events-v1|addons-advance-donation-v1)$/.test(k));
 for(const key of required)if(!(key in incoming))throw Error("バックアップに既存データのキーがありません: "+key);
 const annualReview=await annualRestoreReview(current.data,incoming,sessionUid);
 tkRequireReadSession(sessionUid);
 if(expectedAnnualPreview!==null)requireAnnualPreview(annualReview,expectedAnnualPreview);
 // Preserve new extensions unknown to this backup; explicit user confirmation is still required in the UI.
 const target={...current.data,...incoming};
 return {current,target,readRoot,url,appCheck,sessionUid,annualReview};
}
export async function restoreBackupAtomically(backup,{tkRequireReadSession,tkPrepareRestoreBackup,tkRestoreDeepEqual,writePreRestoreBackup,request,tkCloudBaselines,clearCache}){
 const startUid=tkRequireReadSession();
 const {current,target:planned,readRoot,url,appCheck,sessionUid}=await tkPrepareRestoreBackup(backup);
 tkRequireReadSession(startUid);
 if(tkRestoreDeepEqual(planned,current.data))return;
 const guarded=await planAnchoredRoot(current.data,planned),target=guarded.target;
 const headers={"Content-Type":"application/json","if-match":current.etag};if(!appCheck)throw Error("アプリ認証（App Check）を取得できません。通信を中止しました。再読み込みしてください");headers["X-Firebase-AppCheck"]=appCheck;
 if(sessionUid!==startUid)throw Error("復元前の認証状態が一致しません");
 writePreRestoreBackup(JSON.stringify({schemaVersion:1,_version:2,_date:new Date().toISOString(),...householdData(current.data)}));
 let result;try{result=await putAnchoredRoot(url,current.data,guarded,{request,appCheck,etag:current.etag,checkSession:()=>tkRequireReadSession(startUid)});}catch{throw Error("復元通信が中断されました。反映済みの可能性があります。再実行せず再読み込みしてください");}
 if(result.status===412)throw Error("別端末の更新が検出されました。復元を中止しました");
 if(!result.ok)throw Error("一括復元に失敗 (HTTP "+result.status+")");
 tkRequireReadSession(startUid);
 const check=await readRoot();
 tkRequireReadSession(startUid);
 if(!tkRestoreDeepEqual(check.data,target))throw Error("復元の読戻し検証に失敗しました。再実行せず状態を確認してください");
 tkCloudBaselines.clear();
 clearCache();
}
