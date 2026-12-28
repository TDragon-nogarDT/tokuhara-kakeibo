import {validateMonthlyMarker} from "./payroll-feature.mjs";
import {validatePersonalDetails} from "./payroll-feature.mjs";
import {isAnnualKey,validateAnnualEntry} from "./payroll-feature.mjs";
// Structural validation and equality only; no network, storage or credentials.
export function tkRestoreDeepEqual(a,b){
 if(a===b)return true;
 if(!a||!b||typeof a!=="object"||typeof b!=="object"||Array.isArray(a)!==Array.isArray(b))return false;
 const keysA=Object.keys(a),keysB=Object.keys(b);
 return keysA.length===keysB.length&&keysA.every(key=>Object.prototype.hasOwnProperty.call(b,key)&&tkRestoreDeepEqual(a[key],b[key]));
}
// Export and restore share the same conservative structural contract.
export function tkValidateBackupData(data){
 const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
 const month=/^\d{4}-(0[1-9]|1[0-2])$/;
 if(!object(data)||typeof data["tokuhara-master-v2"]!=="string")throw Error("保存済みマスターがありません");
 if(!Object.keys(data).some(k=>/^tokuhara-month-\d{4}-(0[1-9]|1[0-2])-v2$/.test(k)))throw Error("月次データがありません");
 for(const [key,value] of Object.entries(data)){
  if(!/^(tokuhara-.+|personal_\d{4}-(0[1-9]|1[0-2])_(tocchan|sae))$/.test(key)||/[.#$\[\]\/\x00-\x1f\x7f]/.test(key)||typeof value!=="string")throw Error("対応していない保存キーまたは形式があります: "+key);
  if(isAnnualKey(key)){validateAnnualEntry(key,value);continue;}
  let obj;try{obj=JSON.parse(value)}catch{throw Error("内部JSONが不正です: "+key)}
  if(key==="tokuhara-master-v2"&&(!object(obj)||!["fixedExpenses","subscriptions","savings"].every(k=>Array.isArray(obj[k]))))throw Error("マスター形式が不正です");
  if(key.startsWith("tokuhara-month-")&&(!/^tokuhara-month-\d{4}-(0[1-9]|1[0-2])-v2$/.test(key)||!object(obj)||!Array.isArray(obj.variableExpenses)||(obj.fixedOverrides!==undefined&&!object(obj.fixedOverrides))))throw Error("月次データ形式が不正です: "+key);
  if(key.startsWith("personal_")&&(!object(obj)||!Array.isArray(obj.expenses)))throw Error("個人費形式が不正です: "+key);
  if(key.startsWith("personal_")){validatePersonalDetails(key,obj);validateMonthlyMarker(obj);}
  if(key==="tokuhara-asset-master-v1"&&(!object(obj)||!Array.isArray(obj.accounts)))throw Error("資産マスター形式が不正です");
  if(key.startsWith("tokuhara-asset-")&&key!=="tokuhara-asset-master-v1"&&(!/^tokuhara-asset-\d{4}-(0[1-9]|1[0-2])-v1$/.test(key)||!object(obj)||(obj.balances!==undefined&&!object(obj.balances))))throw Error("資産月次形式が不正です: "+key);
  if(key==="tokuhara-locked-v1"&&(!Array.isArray(obj)||obj.some(m=>typeof m!=="string"||!month.test(m))))throw Error("締め済み月形式が不正です");
  if((key==="tokuhara-events-v1"||key==="tokuhara-life-events-v1")&&!Array.isArray(obj))throw Error("ライフイベント形式が不正です");
  if(key==="tokuhara-addons-advance-donation-v1"&&(!object(obj)||obj.schema!==2||!Array.isArray(obj.advances)||!Array.isArray(obj.donations)))throw Error("立替・寄附台帳形式が不正です");
 }
}
