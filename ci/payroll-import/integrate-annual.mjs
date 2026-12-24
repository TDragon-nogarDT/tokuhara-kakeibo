// Scratch test integration only. All anchors must be exact and unique.
import assert from 'node:assert/strict';
export function integrateAnnual(html,{useLedger=false,useMonthlyLedger=false}={}){
 const replace=(a,b)=>{assert.equal(html.split(a).length,2,'Review annual integration anchor '+a.slice(0,100));html=html.replace(a,()=>b);};
 replace('import { buildExpenseCsv,','import {createAnnualStore} from "./payroll-import/annual-store.mjs";\nimport {attachPayrollDetails} from "./payroll-import/payroll-details.mjs";\nimport {createAnnualTaxPanel} from "./payroll-import/annual-editor.mjs";\nimport { buildExpenseCsv,');
 replace('function kde({master:',`const TkAnnualTaxStore=createAnnualStore({requireSession:tkRequireReadSession,readState:tkCloudGetState,saveExpected:(key,expected,raw,uid)=>{tkRequireReadSession(uid);tkSetWriteBaseline(key,expected);return tkCloudCasSave(key,raw,{allowUnloaded:false});},readMonth:Dt,${useLedger?"readLedgerRoot:()=>tkExportBackupSnapshot(),":""}${useMonthlyLedger?'useMonthlyLedger:true,':''}buildReport:args=>attachPayrollDetails(buildIncomeDeductionReport(args),args.records,args.detailStates)});
const TkAnnualTaxPanel=createAnnualTaxPanel(A,u,TkAnnualTaxStore);
function kde({master:`);
 replace('id:"income",l:"📊 年収"','id:"income",l:"📊 年収・税金"');
 replace('onClick:()=>m.id==="income"&&onOpenIncome?onOpenIncome():f(m.id)','onClick:()=>{if(d!==m.id&&mayLeavePayrollDraft())f(m.id)}');
 replace('d==="income"&&u.jsx(TkAnnualIncomePanel,{month:propMonth})','d==="income"&&u.jsx(TkAnnualTaxPanel,{month:propMonth,theme:h,currentMonth:eN(),uid:(()=>{try{return tkRequireReadSession()}catch{return null}})(),sessionCurrent:uid=>{try{return !!uid&&tkRequireReadSession(uid)===uid}catch{return false}},legacyPanel:year=>u.jsx(TkAnnualIncomePanel,{month:year+"-01"},year)})');
 return html;
}
