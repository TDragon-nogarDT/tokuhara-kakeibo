// Offline financial checks. Output only aggregate counts; never print records, amounts, names or paths.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [mode,arg]=process.argv.slice(2);
const root=mode==='--test'?path.resolve(arg||'.'):path.resolve(import.meta.dirname,'..');
const load=n=>import(pathToFileURL(path.join(root,n)).href);
const {tkValidateBackupData}=await load('backup-integrity.mjs');
const {calculateHouseholdTotals}=await load('finance-core.mjs');
const {monthlyAssetSummary,activeAccount,validMonth}=await load('asset-phase2b.mjs');
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const numeric=n=>(finite(n)||(typeof n==='string'&&n.trim()!==''&&Number.isFinite(Number(n))));
const equal=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<1e-7;
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const monthKey=k=>k.slice(15,22);
const fields=['total','tocchan','sae'];
const zero=()=>({total:0,tocchan:0,sae:0});
function audit(backup,{todayMonth}={}){
 const {schemaVersion,_version,_date,_autoBackupBefore,...raw}=backup;
 assert.equal(schemaVersion,1);
 tkValidateBackupData(raw);
 const data=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,JSON.parse(v)]));
 const now=todayMonth||new Date(_date).toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'}).slice(0,7);
 assert(validMonth(now));
 const result={
  tax:{checked:0,legacyNoRaw:0,invalid:0,amountMismatch:0,receiptChecked:0,receiptMismatch:0,itemTotalsMismatch:0,itemSplitMismatch:0,incomeSignMismatch:0},
  settlement:{months:0,rows:0,unclassified:0,ambiguous:0,settledNonPersonal:0,calculationMismatch:0,unverifiableMonths:0,missingHistoricalSnapshot:0},
  fixed:{rows:0,invalidAmount:0,splitMismatch:0,duplicateOrMissingId:0,overrideChecked:0,orphanOverride:0,recurringRows:0,recurringInvalid:0},
  assets:{accounts:0,accountIssues:0,snapshots:0,snapshotIssues:0,invalidBalances:0,unknownAccountBalances:0,missingActiveBalances:0,unrecordedMonths:0,summaryMismatch:0},
  income:{records:0,invalidAmounts:0,missingGrossWithNet:0,netAboveGross:0,expectedSalaryRecords:0,missingSalaryRecords:0,missingSalaryGross:0,expectedBonusRecords:0,missingBonusRecords:0,personalRows:0}
 };
 const {tax,settlement:s,fixed:f,assets:a,income:i}=result;
 function taxRow(x,isIncome=false){
  if(!x||!finite(x.total)){tax.invalid++;return;}
  if(x.rawAmt===undefined||x.rawAmt===null){tax.legacyNoRaw++;return;}
  if(!numeric(x.rawAmt)||!['inc','8','10'].includes(x.tax??'inc')){tax.invalid++;return;}
  tax.checked++;
  const n=Number(x.rawAmt),t=x.tax==='8'?Math.round(n*1.08):x.tax==='10'?Math.round(n*1.1):n;
  if(!equal(x.total,isIncome?-Math.abs(t):t))tax.amountMismatch++;
 }
 function expense(row,joint){
  if(row.isIncome&&(!finite(row.total)||row.total>0||(joint&&[row.tocchan,row.sae].some(x=>!finite(x)||x>0))))tax.incomeSignMismatch++;
  if(Array.isArray(row.items)&&row.items.length){
   for(const x of row.items){
    taxRow(x,row.isIncome===true);
    if(joint&&(!fields.every(k=>finite(x?.[k]))||!equal(x.total,x.tocchan+x.sae)))tax.itemSplitMismatch++;
   }
   for(const key of joint?fields:['total'])if(!row.items.every(x=>finite(x?.[key]))||!equal(row[key],row.items.reduce((n,x)=>n+x[key],0)))tax.itemTotalsMismatch++;
  }else taxRow(row,row.isIncome===true);
  if(row.receiptTotal!==undefined&&row.receiptTotal!==null){
   tax.receiptChecked++;
   if(!numeric(row.receiptTotal)||!equal(Math.abs(row.total),Math.abs(Number(row.receiptTotal))))tax.receiptMismatch++;
  }
 }
 const master=data['tokuhara-master-v2'];
 function fixedRow(row){
  f.rows++;
  if(!fields.every(k=>finite(row?.[k])))f.invalidAmount++;
  else if(!equal(row.total,row.tocchan+row.sae))f.splitMismatch++;
 }
 function group(m){
  const ids=new Set();
  for(const key of ['fixedExpenses','subscriptions','savings'])for(const row of m[key]||[]){
   fixedRow(row);
   if(row?.id===undefined||row?.id===null||ids.has(String(row.id)))f.duplicateOrMissingId++;
   ids.add(String(row?.id));
  }
  return ids;
 }
 function recur(rows){
  for(const row of rows||[]){f.recurringRows++;if(!finite(row?.total))f.recurringInvalid++;}
 }
 group(master);
 for(const rows of Object.values(master.personalRecurring||{}))recur(rows);
 for(const [key,month] of Object.entries(data)){
  if(!key.startsWith('tokuhara-month-'))continue;
  const ym=monthKey(key),snap=ym===now?null:month._masterSnapshot;
  if(ym<now&&!snap)s.missingHistoricalSnapshot++;
  if(month._masterSnapshot)group(month._masterSnapshot);
  const selected=snap||master,fix=selected.fixedExpenses||master.fixedExpenses,sub=selected.subscriptions||master.subscriptions,save=selected.savings||master.savings;
  const ids=new Set([...fix,...sub].map(x=>String(x.id)));
  for(const [id,v] of Object.entries(month.fixedOverrides||{})){
   if(v==null)continue; // reset sentinel
   f.overrideChecked++;fixedRow(v);
   if(!ids.has(id))f.orphanOverride++;
  }
  s.months++;
  let expected=zero(),inter=0,canCheck=true;
  function add(row){if(!fields.every(k=>finite(row?.[k]))){canCheck=false;return;}for(const k of fields)expected[k]+=row[k];}
  for(const x of [...fix,...sub])add(month.fixedOverrides?.[x.id]||x);
  for(const x of save)add(x);
  const activeSavings=new Set(save.filter(x=>x.total>0).map(x=>x.name+'（貯蓄口座）'));
  for(const row of month.variableExpenses){
   s.rows++;expense(row,true);
   const method=row.method||'',personalT=typeof method==='string'&&!method.includes('家族')&&method.includes('とっくん'),personalS=typeof method==='string'&&!method.includes('家族')&&method.includes('さえさん'),savings=activeSavings.has(method),shared=typeof method==='string'&&/^(共同|家族)(クレカ|口座)/.test(method);
   if([personalT,personalS,savings,shared].filter(Boolean).length>1){s.ambiguous++;canCheck=false;continue;}
   if(!personalT&&!personalS&&!savings&&!shared){s.unclassified++;canCheck=false;continue;}
   if(!fields.every(k=>finite(row[k]))){canCheck=false;continue;}
   if(row.settled){if(!personalT&&!personalS)s.settledNonPersonal++;continue;}
   if(savings)continue;
   if(personalT)inter+=row.sae;
   else if(personalS)inter-=row.tocchan;
   else add(row);
  }
  const advance=snap?.advanceTransfer??master.advanceTransfer;
  if(!finite(advance))canCheck=false;
  if(!canCheck){s.unverifiableMonths++;continue;}
  const actual=calculateHouseholdTotals(master,month,ym===now);
  if(!equal(expected.tocchan-advance,actual.tocchanBalance)||!equal(expected.sae-advance,actual.saeBalance)||!equal(inter,actual.interPerson))s.calculationMismatch++;
 }
 for(const [key,p] of Object.entries(data))if(key.startsWith('personal_')){
  i.records++;recur(p._recurringSnapshot);
  for(const row of p.expenses){i.personalRows++;expense(row,false);}
  for(const k of ['grossIncome','income','grossBonus','bonus'])if(p[k]!=null&&!numeric(p[k]))i.invalidAmounts++;
  for(const [g,n] of [['grossIncome','income'],['grossBonus','bonus']]){
   if(numeric(p[n])&&Number(p[n])!==0&&(!numeric(p[g])||Number(p[g])===0))i.missingGrossWithNet++;
   if(numeric(p[g])&&numeric(p[n])&&Number(p[g])!==0&&Number(p[n])>Number(p[g]))i.netAboveGross++;
  }
 }
 // Annual salary uses February through next January; bonuses January through December.
 // Only elapsed months are expected, and absent records are coverage gaps, not zero or corruption.
 const year=Number(now.slice(0,4));
 for(const person of ['tocchan','sae'])for(let j=0;j<13;j++){
  const ym=j===12?`${year+1}-01`:`${year}-${String(j+1).padStart(2,'0')}`;
  if(ym>=now)continue;
  const p=data['personal_'+ym+'_'+person];
  if(j>0){i.expectedSalaryRecords++;if(!p)i.missingSalaryRecords++;else if(!numeric(p.grossIncome)||Number(p.grossIncome)===0)i.missingSalaryGross++;}
  if(j<12){i.expectedBonusRecords++;if(!p)i.missingBonusRecords++;}
 }
 const am=data['tokuhara-asset-master-v1'];
 const accounts=am?.accounts||[],ids=new Set(),goodAccounts=[];
 for(const x of accounts){
  a.accounts++;
  if(!x||typeof x.id!=='string'||!x.id||ids.has(x.id)||!['asset','liability'].includes(x.kind)||!['tocchan','sae','shared'].includes(x.owner)||(x.startMonth&&!validMonth(x.startMonth))||(x.endMonth&&!validMonth(x.endMonth))||(x.startMonth&&x.endMonth&&x.startMonth>=x.endMonth)){a.accountIssues++;continue;}
  ids.add(x.id);goodAccounts.push(x);
 }
 const assetMonths=new Set();
 for(const [key,snapshot] of Object.entries(data)){
  const match=/^tokuhara-asset-(\d{4}-\d{2})-v1$/.exec(key);if(!match)continue;
  const ym=match[1];assetMonths.add(ym);a.snapshots++;
  if(snapshot.month&&snapshot.month!==ym||snapshot.asOfDate&&(!validDate(snapshot.asOfDate)||snapshot.asOfDate.slice(0,7)!==ym))a.snapshotIssues++;
  const balances=snapshot.balances||{};
  for(const [id,v] of Object.entries(balances)){
   if(!ids.has(id))a.unknownAccountBalances++;
   if(v!==null&&v!==''&&!numeric(v))a.invalidBalances++;
  }
  const active=goodAccounts.filter(x=>activeAccount(x,ym));
  const missing=active.filter(x=>!numeric(balances[x.id])).length;a.missingActiveBalances+=missing;
  if(ym<=now){
   const expected=missing||active.length===0?null:active.reduce((sum,x)=>sum+Number(balances[x.id])*(x.kind==='liability'?-1:1),0);
   const actual=monthlyAssetSummary({accounts:goodAccounts},snapshot,ym,{todayMonth:now}).netWorth;
   if(expected===null?actual!==null:!equal(expected,actual))a.summaryMismatch++;
  }
 }
 for(let j=1;j<=12;j++){const ym=`${year}-${String(j).padStart(2,'0')}`;if(ym<now&&goodAccounts.some(x=>activeAccount(x,ym))&&!assetMonths.has(ym))a.unrecordedMonths++;}
 return result;
}
if(mode==='--test'){
 const fixed={id:'f',total:20,tocchan:5,sae:15};
 const master={advanceTransfer:100,fixedExpenses:[fixed],subscriptions:[],savings:[]};
 const row={date:'2026-12-01',total:108,rawAmt:'100',tax:'8',tocchan:54,sae:54,method:'共同口座'};
 const p={grossIncome:10,income:15,grossBonus:0,bonus:5,expenses:[{total:111,rawAmt:'100',tax:'10'},{total:22}]};
 const wrap=(x)=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,JSON.stringify(v)]));
 const base={schemaVersion:1,_date:'2026-12-01T00:00:00Z',...wrap({
  'tokuhara-master-v2':master,
  'tokuhara-month-2026-12-v2':{variableExpenses:[row,{...row,method:'とっくん'},{...row,method:'さえさん',settled:true}]},
  'personal_2026-03_tocchan':p,
  'tokuhara-asset-master-v1':{accounts:[{id:'a',kind:'asset',owner:'shared',startMonth:'2026-12'},{id:'b',kind:'liability',owner:'shared',startMonth:'2026-12'}]},
  'tokuhara-asset-2026-12-v1':{month:'2026-12',balances:{a:0,b:2}}
 })};
 const out=audit(base);
 assert.equal(out.tax.checked,4);assert.equal(out.tax.amountMismatch,1);assert.equal(out.tax.legacyNoRaw,1);
 assert.equal(out.settlement.calculationMismatch,0);assert.equal(out.settlement.unverifiableMonths,0);
 assert.equal(out.assets.missingActiveBalances,0);assert.equal(out.assets.summaryMismatch,0);
 assert.equal(out.income.missingGrossWithNet,1);assert.equal(out.income.netAboveGross,1);
 const second=audit({...base,...wrap({'tokuhara-month-2026-12-v2':{variableExpenses:[{...row,method:'unknown'}],fixedOverrides:{orphan:{...fixed,tocchan:99}}},'tokuhara-asset-2026-12-v1':{month:'2026-12',balances:{a:0}}})});
 assert.equal(second.settlement.unclassified,1);assert.equal(second.settlement.unverifiableMonths,1);assert.equal(second.fixed.orphanOverride,1);assert.equal(second.fixed.splitMismatch,1);assert.equal(second.assets.missingActiveBalances,1);
 assert.throws(()=>audit({...base,_addonBackupStatus:'incomplete'}));
 console.log('PASS: offline financial audit: tax per item, settlement routing, fixed overrides, asset zero/missing, annual income coverage');
}else if(mode==='--file'&&arg){
 try{console.log(JSON.stringify(audit(JSON.parse(fs.readFileSync(arg,'utf8')))))}
 catch{console.error('Input unreadable or invalid. No report generated.');process.exitCode=2;}
}else{console.error('Use --test ROOT or --file BACKUP');process.exitCode=2;}
