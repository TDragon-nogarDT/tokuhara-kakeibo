// A fail-closed source adapter for an ephemeral test build, not a deploy tool.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function integrateMonthly(html,{enableDetails=false,useLedger=false}={}){
 const flag=useLedger?"tkPayrollStagingAllowed()":enableDetails===true?"true":"false";
 function replace(before,after){
  assert.equal(html.split(before).length,2,'Review monthly integration anchor: '+before.slice(0,120));
  html=html.replace(before,()=>after);
 }
 replace('import { buildExpenseCsv,','import {mayLeavePayrollDraft} from "./payroll-import/payroll-form-ui.mjs";\nimport {createMonthlyIncomeEditor,incomeSignature,reviewedIncomeRecord} from "./payroll-import/monthly-editor.mjs";\nimport { buildExpenseCsv,');
 replace('function Mde({personalData:','const TkMonthlyIncomeEditor=createMonthlyIncomeEditor(A,u);\nfunction Mde({personalData:');
 replace('allPersonalData:propAllPersonalData={},readOnly=false}){var ae;','allPersonalData:propAllPersonalData={},readOnly=false,payrollUid=null,payrollSessionCurrent=()=>false}){var ae;');
 replace('onClick:()=>g(q),className:"press",style:{flex:1,padding:"10px",borderRadius:10,border:"none",cursor:"pointer",background:p===q?','onClick:()=>{if(p!==q){if(!mayLeavePayrollDraft())return;w(false)}g(q)},className:"press",style:{flex:1,padding:"10px",borderRadius:10,border:"none",cursor:"pointer",background:p===q?');
 const start=html.indexOf('E&&!readOnly?u.jsxs(A.Fragment,{children:[u.jsx("div",{style:{display:"grid",gridTemplateColumns:');
 const end=html.indexOf('):!readOnly&&u.jsxs("button",{onClick:()=>{T(O_salary?',start);
 assert(start>0&&end>start);
 replace(html.slice(start,end+1),'E&&!readOnly?u.jsx(TkMonthlyIncomeEditor,{record:propPersonalData[p],month:propMonth,person:p,uid:payrollUid,sessionCurrent:payrollSessionCurrent,onSave:propOnSaveIncome,onClose:()=>w(false),theme:h,accent:I,detailsEnabled:'+flag+(useLedger?",loadLedger:tkPayrollStagingAllowed()?tkLoadMonthlyDetailGuard:null":"")+'},p+":"+propMonth+":"+payrollUid)');
 replace('onClick:()=>{T(O_salary?String(O_salary):""),Tb(O_bonus?String(O_bonus):""),Tg(O_gross?String(O_gross):""),Tgb(O_grossBonus?String(O_grossBonus):""),w(!0)}','onClick:()=>w(true)');
 replace('onClick:()=>{T(""),w(!0)}','onClick:()=>w(true)');
 replace('E=async(month,person,next)=>{','E=async(month,person,next,expectedUid=null,ledgerGuard=null)=>{');
 replace('try{return await tkWithMonthLock(month,async()=>{\n  await tkAssertMonthOpen(month);\n  const original=tkCloudBaselines.get(tkWriteBaselineKey(x(month,person)));','try{return await tkWithMonthLock(month,async()=>{\n  if(expectedUid)tkRequireReadSession(expectedUid);\n  await tkAssertMonthOpen(month);\n  if(expectedUid)tkRequireReadSession(expectedUid);\n  const original=tkCloudBaselines.get(tkWriteBaselineKey(x(month,person)));');
 replace('await fr(x(month,person),JSON.stringify(finalRe));','if(expectedUid)tkRequireReadSession(expectedUid);\n  await fr(x(month,person),JSON.stringify(finalRe));\n  if(expectedUid)tkRequireReadSession(expectedUid);');
 replace('w=async(person,value)=>{\n const re=','w=async(person,value,guard)=>{\n if(guard){try{const uid=tkRequireReadSession(guard.uid);if(tkSelectedMonth.current!==C||tkPersonalLoadedMonth.current!==C||tkMonthReadOnly)throw Error("scope");const next=reviewedIncomeRecord(y[person],value,guard,{month:C,person,uid,allowDetails:'+flag+'});return E(C,person,next,uid,'+(useLedger?"tkPayrollStagingAllowed()?guard:null":"null")+');}catch{Yr("対象・登録金額・ログイン状態が変わりました。保存を中止しました","warning");return false;}}\n const re=');
 replace('d==="personal"&&u.jsx(Mde,{personalData:y,loading:b,month:C,readOnly:tkMonthReadOnly,','d==="personal"&&u.jsx(Mde,{personalData:y,loading:b||tkPersonalLoadedMonth.current!==C,month:C,readOnly:tkMonthReadOnly,payrollUid:t?.uid??null,payrollSessionCurrent:uid=>{try{return !!uid&&tkRequireReadSession(uid)===uid}catch{return false}},');
 replace('allPersonalData:y},C+":"+tkMonthReadOnly),d==="summary"','allPersonalData:y},C+":"+tkMonthReadOnly+":"+(t?.uid??"")),d==="summary"');
 replace('tkNavigate=tab=>{setTkReportEntry','tkNavigate=tab=>{if(!mayLeavePayrollDraft())return;setTkReportEntry');
 replace('u.jsx("select",{value:C,onChange:F=>N(F.target.value)','u.jsx("select",{value:C,onChange:F=>{if(F.target.value===C||!mayLeavePayrollDraft()){F.target.value=C;return}N(F.target.value)}');
 replace('tkOpenAssetManager=()=>{setTkManagementEntry','tkOpenAssetManager=()=>{if(!mayLeavePayrollDraft())return;setTkManagementEntry');
 replace('tkOpenIncomeReport=()=>{setTkReportEntry','tkOpenIncomeReport=()=>{if(!mayLeavePayrollDraft())return;setTkReportEntry');
 replace('},vN=async()=>{\n const month=C,closed=ee.has(month),uid=t?.uid;','},vN=async()=>{\n if(!mayLeavePayrollDraft())return;\n const month=C,closed=ee.has(month),uid=t?.uid;');
 if(useLedger){
  replace('import {mayLeavePayrollDraft}', 'import {loadMonthlyDetailGuard,saveMonthlyDetail} from "./payroll-import/monthly-detail-transport.mjs";\nimport {mayLeavePayrollDraft}');
  replace('async function tkExportBackupSnapshot(meta={})',`function tkPayrollStagingAllowed(){return typeof window.APP_VERSION==="string"&&window.APP_VERSION.endsWith("-STAGING")&&["https://tokuhara-kakeibo-staging.web.app","https://tokuhara-kakeibo-staging.firebaseapp.com","http://127.0.0.1:8787","http://localhost:8787"].includes(location.origin);}
function tkMonthlyDetailDeps(beforePut=()=>{}){return {allowed:tkPayrollStagingAllowed,requireSession:tkRequireReadSession,isOffline:()=>navigator.onLine===false,getAuthTok,getAppCheckTok,rootUrl:token=>{const path=Xue.split("/").map(encodeURIComponent).join("/");return Yue.databaseURL.replace(/\\/$/,"")+"/"+path+".json?auth="+encodeURIComponent(token);},request:(url,options)=>fetch(url,options),validateRoot:tkValidateBackupData,deepEqual:tkRestoreDeepEqual,recurringSnapshot:(data,month,person,next)=>{const master=JSON.parse(data["tokuhara-master-v2"]);return month>=eN()?__tkRecurringForMonth(master,person,month,null):(next._recurringSnapshot||__tkRecurringForMonth(master,person,month,null));},beforePut};}
function tkLoadMonthlyDetailGuard(scope){return loadMonthlyDetailGuard(scope,tkMonthlyDetailDeps());}
async function tkExportBackupSnapshot(meta={})`);
  replace('const finalRe={...next,_recurringSnapshot:', 'let finalRe={...next,_recurringSnapshot:');
  replace('await fr(x(month,person),JSON.stringify(finalRe));',`if(ledgerGuard){
   if(!ledgerGuard.ledger||original!==ledgerGuard.ledger.expectedPersonal)throw Error("給与履歴が最新の読み込みデータと一致しません");
   const outcome=await saveMonthlyDetail({month,person,uid:expectedUid,expectedPersonal:ledgerGuard.ledger.expectedPersonal,expectedHead:ledgerGuard.ledger.expectedHead,next,reconfirmStale:ledgerGuard.reconfirmStale},tkMonthlyDetailDeps(()=>{if(month!==tkSelectedMonth.current||tkPersonalLoadedMonth.current!==month)throw Error("対象月が変わりました");}));
   finalRe=JSON.parse(outcome.value);tkSetWriteBaseline(x(month,person),outcome.value);
   writeVerifiedCache(()=>localStorage,tokLocalCacheKey(x(month,person)),x(month,person),outcome.value);
  }else await fr(x(month,person),JSON.stringify(finalRe));`);
 }
 return html;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,input,output]=process.argv;
 assert(input&&output&&input!==output,'Specify separate scratch output');
 writeFileSync(output,integrateMonthly(readFileSync(input,'utf8')));
}
