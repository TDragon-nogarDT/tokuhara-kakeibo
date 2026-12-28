// Fail closed on changes to reviewed source anchors. Test copies only for now.
import assert from 'node:assert/strict';
function patch(source,a,b){assert.equal(source.split(a).length,2,'Review annual backup integration anchor: '+a.slice(0,140));return source.replace(a,()=>b);}
export function integrateBackupIntegrity(source){
 source='import {validateMonthlyMarker} from "./payroll-import/monthly-detail-ledger.mjs";\nimport {validatePersonalDetails} from "./payroll-import/payroll-details.mjs";\nimport {isAnnualKey,validateAnnualEntry} from "./payroll-import/annual-backup.mjs";\n'+source;
 source=patch(source,'  if(key.startsWith("personal_")&&(!object(obj)||!Array.isArray(obj.expenses)))throw Error("個人費形式が不正です: "+key);','  if(key.startsWith("personal_")&&(!object(obj)||!Array.isArray(obj.expenses)))throw Error("個人費形式が不正です: "+key);\n  if(key.startsWith("personal_")){validatePersonalDetails(key,obj);validateMonthlyMarker(obj);}');
 return patch(source,'  let obj;try{obj=JSON.parse(value)}','  if(isAnnualKey(key)){validateAnnualEntry(key,value);continue;}\n  let obj;try{obj=JSON.parse(value)}');
}
export function integrateBackupTransport(source){
 source='import {annualRestoreReview,requireAnnualPreview,validateAllAnnualLedgers,validateAllMonthlyDetailLedgers} from "./payroll-import/annual-backup.mjs";\n'+source;
 source=patch(source,' tkValidateBackupData(household);',' tkValidateBackupData(household);\n await validateAllAnnualLedgers(household);await validateAllMonthlyDetailLedgers(household);tkRequireReadSession(sessionUid);');
 source=patch(source,'prepareRestoreBackup(backup,{tkRequireReadSession,getAuthTok,getAppCheckTok,rootUrl,request,tkValidateBackupData})','prepareRestoreBackup(backup,{tkRequireReadSession,getAuthTok,getAppCheckTok,rootUrl,request,tkValidateBackupData,expectedAnnualPreview=null})');
 source=patch(source,' // Preserve new extensions unknown to this backup;',` const annualReview=await annualRestoreReview(current.data,incoming,sessionUid);
 tkRequireReadSession(sessionUid);
 if(expectedAnnualPreview!==null)requireAnnualPreview(annualReview,expectedAnnualPreview);
 // Preserve new extensions unknown to this backup;`);
 return patch(source,'return {current,target,readRoot,url,appCheck,sessionUid};','return {current,target,readRoot,url,appCheck,sessionUid,annualReview};');
}
export function integrateBackupHtml(html){
 const replace=(a,b)=>{html=patch(html,a,b);};
 replace('import { tkRestoreDeepEqual, tkValidateBackupData } from "./backup-integrity.mjs";','import { tkRestoreDeepEqual, tkValidateBackupData } from "./backup-integrity.mjs";\nimport {isAnnualKey,validateAnnualEntry} from "./payroll-import/annual-backup.mjs";');
 replace('async function tkPrepareRestoreBackup(backup){return prepareRestoreBackup(backup,{tkRequireReadSession,getAuthTok,getAppCheckTok,','async function tkPrepareRestoreBackup(backup,expectedAnnualPreview=null){return prepareRestoreBackup(backup,{expectedAnnualPreview,tkRequireReadSession,getAuthTok,getAppCheckTok,');
 replace('async function tkRestoreBackupAtomically(backup){return restoreBackupAtomically(backup,{tkRequireReadSession,tkPrepareRestoreBackup,','async function tkRestoreBackupAtomically(backup,annualToken){if(typeof annualToken!=="string")throw Error("復元テストを行ってください");return restoreBackupAtomically(backup,{tkRequireReadSession,tkPrepareRestoreBackup:b=>tkPrepareRestoreBackup(b,annualToken),');
 replace('let w=0,S=0,T=!1,C=!1,N=!1,assetMonths=0,assetMaster=!1;','let w=0,S=0,T=!1,C=!1,N=!1,assetMonths=0,assetMaster=!1,annualReview=null;');
 replace('else warns.push(`未認識のデータキー: ${B}`)','else if(isAnnualKey(B)){try{validateAnnualEntry(B,W)}catch(err){x.push(String(err.message||err))}}else warns.push(`未認識のデータキー: ${B}`)');
 replace('if(x.length===0)try{await tkPrepareRestoreBackup(m)}','if(x.length===0)try{annualReview=(await tkPrepareRestoreBackup(m)).annualReview}');
 replace('G({ok:x.length===0,errors:x,warnings:warns,keys:E.length','G({ok:x.length===0&&!!annualReview,annualReview,errors:x,warnings:warns,keys:E.length');
 replace('b=async()=>{if(await pi(`現在の全データを復元します。','b=async()=>{if(!M?.ok||!M.annualReview?.token||s)return;const annualToken=M.annualReview.token;if(await pi(`現在の全データを復元します。');
 replace('await tkRestoreBackupAtomically(x);','await tkRestoreBackupAtomically(x,annualToken);');
 replace('M.errors.length>0&&u.jsxs("div",','M.annualReview&&u.jsxs("section",{"aria-label":"年次データの復元対象",style:{marginTop:8,display:"grid",gap:4},children:[u.jsx("strong",{children:"年次データ（源泉徴収票）"}),u.jsxs("div",{children:["対象：",M.annualReview.summary.records,"件 ／ 票：",M.annualReview.summary.slips,"件 ／ 変更：",M.annualReview.summary.changed,"件"]}),u.jsxs("div",{children:["給与・賞与内訳：",M.annualReview.summary.detailRecords,"件 ／ 変更：",M.annualReview.summary.detailChanged,"件"]}),M.annualReview.summary.detailStale>0&&u.jsx("div",{role:"alert",style:{color:h.warning},children:"旧版の給与・賞与内訳が "+M.annualReview.summary.detailStale+"件あります。履歴は保持し、年次集計から除外します。"}),M.annualReview.summary.detailRollback>0&&u.jsx("div",{role:"alert",style:{color:h.warning},children:"過去の照合時点に戻る控除内訳があります。"}),...M.annualReview.summary.detailRows.slice(0,20).map(row=>u.jsx("div",{children:row.key.slice(9,16)+"・"+(row.key.endsWith("tocchan")?"とっくん":"さえさん")+"・"+(row.kind==="salary"?"給与":"賞与")+(row.stale?"（集計対象外）":row.rollback?"（旧版へ）":"（更新）")},row.key+row.kind)),u.jsx("div",{children:"履歴方式の年次記録は古いバックアップから復元しても最新版を保持します。"}),M.annualReview.summary.rollback>0&&u.jsx("div",{role:"alert",style:{color:h.warning},children:"過去の版へ戻る年次記録があります。対象をご確認ください。"}),...M.annualReview.summary.rows.map(row=>u.jsx("div",{children:row.year+"年・"+(row.person==="tocchan"?"とっくん":"さえさん")+"：票 "+row.beforeSlips+"→"+row.afterSlips+"件 ／ 版 "+(row.beforeRevision??"新規")+"→"+row.afterRevision+(row.rollback?"（旧版へ）":row.changed?"（更新）":"（変更なし）")},row.year+":"+row.person))]}),M.errors.length>0&&u.jsxs("div",');
 replace('立替・寄附の追加台帳も含めて、家計データをJSONファイルに保存します（追加台帳が取得できなかった場合はJSON内の_addonBackupStatusを確認してください）。安全な場所への定期バックアップを推奨します。','立替・寄附の追加台帳と年次の源泉徴収票記録も含めて、家計データをJSONファイルに保存します。JSONは暗号化されていません。安全な場所への保存を推奨します。');
 replace('u.jsx("textarea",{value:r,onChange:m=>{i(m.target.value),p(null),G(null),d("")},placeholder:"バックアップデータをここに貼り付け..."','u.jsx("textarea",{value:r,disabled:s,onChange:m=>{i(m.target.value),p(null),G(null),d("")},placeholder:"バックアップデータをここに貼り付け..."');
 replace('onClick:v,disabled:!r.trim()','onClick:v,disabled:s||!r.trim()');
 replace('catch(err){d("❌ 復元の完了を確認できません: "+String(err.message||err));l(!1)}','catch(err){G(null);d("❌ 復元の完了を確認できません: "+String(err.message||err));l(!1)}');
 return html;
}
