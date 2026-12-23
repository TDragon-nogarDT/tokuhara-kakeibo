// A fail-closed source adapter for an ephemeral test build, not a deploy tool.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function integrateMonthly(html){
 function replace(before,after){
  assert.equal(html.split(before).length,2,'Review monthly integration anchor: '+before.slice(0,120));
  html=html.replace(before,()=>after);
 }
 replace('import { buildExpenseCsv,','import {createMonthlyIncomeEditor,incomeSignature,reviewedIncomeRecord} from "./payroll-import/monthly-editor.mjs";\nimport { buildExpenseCsv,');
 replace('function Mde({personalData:','const TkMonthlyIncomeEditor=createMonthlyIncomeEditor(A,u);\nfunction Mde({personalData:');
 replace('allPersonalData:propAllPersonalData={},readOnly=false}){var ae;','allPersonalData:propAllPersonalData={},readOnly=false,payrollUid=null,payrollSessionCurrent=()=>false}){var ae;');
 replace('onClick:()=>g(q),className:"press",style:{flex:1,padding:"10px",borderRadius:10,border:"none",cursor:"pointer",background:p===q?','onClick:()=>{if(p!==q)w(false);g(q)},className:"press",style:{flex:1,padding:"10px",borderRadius:10,border:"none",cursor:"pointer",background:p===q?');
 const start=html.indexOf('E&&!readOnly?u.jsxs(A.Fragment,{children:[u.jsx("div",{style:{display:"grid",gridTemplateColumns:');
 const end=html.indexOf('):!readOnly&&u.jsxs("button",{onClick:()=>{T(O_salary?',start);
 assert(start>0&&end>start);
 replace(html.slice(start,end+1),'E&&!readOnly?u.jsx(TkMonthlyIncomeEditor,{record:propPersonalData[p],month:propMonth,person:p,uid:payrollUid,sessionCurrent:payrollSessionCurrent,onSave:propOnSaveIncome,onClose:()=>w(false),theme:h,accent:I},p+":"+propMonth+":"+payrollUid)');
 replace('onClick:()=>{T(O_salary?String(O_salary):""),Tb(O_bonus?String(O_bonus):""),Tg(O_gross?String(O_gross):""),Tgb(O_grossBonus?String(O_grossBonus):""),w(!0)}','onClick:()=>w(true)');
 replace('onClick:()=>{T(""),w(!0)}','onClick:()=>w(true)');
 replace('E=async(month,person,next)=>{','E=async(month,person,next,expectedUid=null)=>{');
 replace('try{return await tkWithMonthLock(month,async()=>{\n  await tkAssertMonthOpen(month);\n  const original=tkCloudBaselines.get(tkWriteBaselineKey(x(month,person)));','try{return await tkWithMonthLock(month,async()=>{\n  if(expectedUid)tkRequireReadSession(expectedUid);\n  await tkAssertMonthOpen(month);\n  if(expectedUid)tkRequireReadSession(expectedUid);\n  const original=tkCloudBaselines.get(tkWriteBaselineKey(x(month,person)));');
 replace('await fr(x(month,person),JSON.stringify(finalRe));','if(expectedUid)tkRequireReadSession(expectedUid);\n  await fr(x(month,person),JSON.stringify(finalRe));\n  if(expectedUid)tkRequireReadSession(expectedUid);');
 replace('w=async(person,value)=>{\n const re=','w=async(person,value,guard)=>{\n if(guard){try{const uid=tkRequireReadSession(guard.uid);if(tkSelectedMonth.current!==C||tkPersonalLoadedMonth.current!==C||tkMonthReadOnly)throw Error("scope");const next=reviewedIncomeRecord(y[person],value,guard,{month:C,person,uid});return E(C,person,next,uid);}catch{Yr("対象・登録金額・ログイン状態が変わりました。保存を中止しました","warning");return false;}}\n const re=');
 replace('d==="personal"&&u.jsx(Mde,{personalData:y,loading:b,month:C,readOnly:tkMonthReadOnly,','d==="personal"&&u.jsx(Mde,{personalData:y,loading:b||tkPersonalLoadedMonth.current!==C,month:C,readOnly:tkMonthReadOnly,payrollUid:t?.uid??null,payrollSessionCurrent:uid=>{try{return !!uid&&tkRequireReadSession(uid)===uid}catch{return false}},');
 replace('allPersonalData:y},C+":"+tkMonthReadOnly),d==="summary"','allPersonalData:y},C+":"+tkMonthReadOnly+":"+(t?.uid??"")),d==="summary"');
 return html;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,input,output]=process.argv;
 assert(input&&output&&input!==output,'Specify separate scratch output');
 writeFileSync(output,integrateMonthly(readFileSync(input,'utf8')));
}
