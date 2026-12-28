// Actual bundled React runtime + components, synthetic props only.
// No app root, Firebase/Auth/App Check, service worker, real accounts or writes.
// Static mode validates extraction/syntax. Browser mode exercises actual React DOM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {syntheticAcceptance} from './synthetic-acceptance.mjs';
const [root='.',driver,chrome]=process.argv.slice(2);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const main=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].find(m=>m[2].includes('function TkLocalQuery('))?.[2];
assert(main,'Missing actual bundled component module');
const extract=(start,end,includeEnd=false)=>{
 const a=main.indexOf(start),b=main.indexOf(end,a+start.length);
 assert(a>=0&&b>a&&main.indexOf(start,a+start.length)===-1&&main.indexOf(end,b+end.length)===-1,'Review extraction anchors: '+start+' / '+end);
 return main.slice(a,b+(includeEnd?end.length:0));
};
// End immediately at createRoot; do not include Firebase or the app entry point.
const react=extract('var Qu=','F_.hydrateRoot;',true);
assert(react.includes('Ce.version="18.3.1"')&&react.includes('aA=F_.createRoot'));
const parts=[react,extract('const jn=',';function Zue(')+';',
 extract('const hn=[',';let _tkIcMode=')+';',
 'const '+extract('VO=["共同クレカ','],$d=')+'];',
 'const '+extract('se=t=>',',We=t=>')+';',
 extract('const _e=',',xr=')+';',
 // Freeze the synthetic scenario month, not the real date or app behavior.
 'const eN=()=>"2026-12";',
 extract('function TkStatementImport(','function Ede('),
 extract('function TkAssetPhase2BPanel(','function TkAssetReport('),
 extract('function TkSpendingInsight(','function Ode('),
 extract('function TkIncomeDeductionAnalysis(','function TkLifePlan('),
 extract('function TkLifePlan(','const TkAnnualTaxStore=')];
const sample=syntheticAcceptance();
const harness=[
 'import {buildSharedSpendingInsight,buildSettlementBasis,calculateHouseholdTotals,buildFixedCostReport,buildLifePlan,buildIncomeDeductionReport,reconcileIncomeDeductions,queryHouseholdReport} from "/finance-core.mjs";',
 'import {analyzeAssetChanges,analyzeLinkedSavingsGoals} from "/asset-phase2b.mjs";',
 'import {STATEMENT_MAX_BYTES,STATEMENT_MAX_SELECTED,decodeStatementCsv,previewStatement,buildStatementExpenseRows} from "/export-calendar.mjs";',
 'import {createOneSyncPanel} from "/onesync-panel.mjs";',
 'import {summarizeBackupHistory} from "/onesync-controller.mjs";',
 ...parts,
 'const fixture='+JSON.stringify(sample)+';',
 `
const month=fixture.month, prior=fixture.prior;
const qrecords={
 [prior]:{variableExpenses:[{name:"試験スーパー",date:prior+"-01",total:1000,category:"food"},{name:"試験値引き",date:prior+"-02",total:-100,category:"food"},{name:"試験収入",date:prior+"-03",total:9000,category:"food",isIncome:true},{name:"試験家電",date:prior+"-04",total:3000,category:"daily",special:true}]},
 [month]:{variableExpenses:[]}
};
const incomeRecords=Array(26).fill(null);
incomeRecords[2]={grossIncome:100000,income:80000};
incomeRecords[3]={grossIncome:80000,income:70000};
const incomeReport=buildIncomeDeductionReport({year:2026,currentMonth:month,records:incomeRecords});
const fixedRecords={
 [prior]:{_masterSnapshot:{fixedExpenses:[{id:"test-fixed",name:"検証用固定費",total:9000}],subscriptions:[]},fixedOverrides:{}},
 [month]:{fixedOverrides:{}}
};
const event={id:"e-test",name:"検証用イベント",targetDate:"2027-04-01",targetAmount:50000};
let panel="",theme="dark",props={},baseline={revision:"initial"},commits=[],attempts=0;
const onCommit=async(review,selected)=>{
 attempts++;
 if(props.failCommit)throw Error("合成保存失敗");
 const preview=previewStatement({table:review.table,columns:review.columns,polarity:review.polarity,month,existing:fixture.joint.variableExpenses});
 commits.push(...buildStatementExpenseRows({preview,selected,method:review.method,category:review.category,split:review.split,methods:VO,categories:vr.map(c=>c.id),makeId:()=>"synthetic-"+(attempts+1)}));
};
const root=aA(document.getElementById("root"));
let historyReads=0,permissionGrants=0,permissionRechecks=0;
const monitorRows=[{slot:"2026-12-19",status:"local-verified"},{slot:"2026-12-18",status:"review"}];
const monitorRuntime={available:()=>true,getScope:()=>"staging:synthetic",controller:()=>({
 status:async()=>({configured:true,enabled:true,slot:"2026-12-20",jobStatus:props.savedToday?"local-verified":"not-attempted",lastVerifiedSlot:props.savedToday?"2026-12-20":"2026-12-19"}),
 folderAccess:async()=>({permission:props.allowFile?"granted":"denied",request:async()=>{permissionGrants++;props.allowFile=true;return "granted"}}),
 verifyLatest:async()=>({slot:"2026-12-19",status:props.fileMismatch?"mismatch":"matched",cloudSync:"unverified"}),
 ...(props.oldHistory?{}:{history:async()=>{historyReads++;return summarizeBackupHistory("2026-12-20",monitorRows)}})
}),tick:async()=>{throw Error("Unexpected save")},refreshAfterPermission:async()=>{permissionRechecks++;props.savedToday=true;return {status:"local-verified"}}};
const Monitor=createOneSyncPanel(A,monitorRuntime);
function render(){
 h=theme==="light"?Jue:jn;
 const views={
  query:()=>u.jsx(TkLocalQuery,{records:props.noRecords?{}:qrecords,loading:!!props.loading,master:fixture.master,selectedMonth:month,selectedMonthKnown:!props.noRecords}),
  statement:()=>u.jsx(TkStatementImport,{month,baseline,existing:fixture.joint.variableExpenses,disabled:!!props.disabled,onCommit}),
  income:()=>u.jsx(TkIncomeDeductionAnalysis,{report:incomeReport}),
  life:()=>u.jsx(TkLifePlan,{events:[event]}),
  spending:()=>u.jsx(TkSpendingInsight,{insight:props.missing?null:buildSharedSpendingInsight({month,today:"2026-12-19",data:fixture.joint,previousData:{variableExpenses:[]}}),loading:false,budgets:fixture.master.budgets}),
  settlement:()=>u.jsx(TkSettlementBasis,{basis:props.missing?null:buildSettlementBasis(fixture.master,fixture.joint,calculateHouseholdTotals(fixture.master,fixture.joint,true),true),recorded:true}),
  fixed:()=>u.jsx(TkFixedCostReport,{report:props.missing?null:buildFixedCostReport({master:fixture.master,records:fixedRecords,month,currentMonth:month,selectedMonthKnown:true}),loading:false}),
  asset:()=>u.jsx(TkAssetPhase2BPanel,{month,master:fixture.assets,snapshots:props.missing?{...fixture.snapshots,[month]:{month,balances:{"test-deposit":60000}}}:fixture.snapshots,savingsGoals:[]}),
  onesync:()=>u.jsx(Monitor,{onRestore:()=>{throw Error("Unexpected restore")}})
 };
 if(!Object.hasOwn(views,panel))throw Error("Unknown synthetic view");
 document.body.style.background=h.bg0;document.body.style.color=h.t1;
 root.render(u.jsxs(A.Fragment,{children:[Jd(),u.jsx("main",{id:"fixture-panel","data-panel":panel,style:{width:"100%",maxWidth:740,margin:"0 auto",padding:8,minWidth:0},children:views[panel]()},panel)]}));
}
window.syntheticUi={
 show(name,t){panel=name;theme=t;props={};baseline={revision:"initial"};commits=[];attempts=0;historyReads=0;permissionGrants=0;permissionRechecks=0;render();},
 patch(p){props={...props,...p};if(p.changeBaseline)baseline={revision:"changed"};render();},
 state(){return {commits,attempts,historyReads,permissionGrants,permissionRechecks};}
};
`].join('\n');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kakeibo-ui-'));
try{
 const file=path.join(temp,'harness.mjs');fs.writeFileSync(file,harness);
 execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log('PASS: nine actual component definitions, bundled React and CSS, isolated harness syntax');
if(!driver){process.exit(0);}
const {chromium}=await import(pathToFileURL(driver).href);
const publicModules=new Set(['/finance-core.mjs','/asset-phase2b.mjs','/export-calendar.mjs','/onesync-panel.mjs','/onesync-controller.mjs','/onesync-store.mjs','/onesync-crypto.mjs','/backup-integrity.mjs','/payroll-feature.mjs']);
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(req.method!=='GET'||url.search){res.writeHead(405);res.end();return;}
 const name=url.pathname;
 if(name==='/'){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'",'Cache-Control':'no-store'});
  res.end('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>合成UI試験</title><body style="margin:0"><div id="root"></div><script type="module" src="/harness.mjs"></script></body></html>');return;
 }
 if(name==='/harness.mjs'||publicModules.has(name)){
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});
  res.end(name==='/harness.mjs'?harness:fs.readFileSync(path.join(root,name.slice(1))));return;
 }
 res.writeHead(404);res.end();
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const origin='http://127.0.0.1:'+server.address().port;
const allowed=new Set(['/','/harness.mjs',...publicModules]);
let browser;
const viewNames=['query','statement','income','life','spending','settlement','fixed','asset','onesync'];
const headings={query:'家計照会',statement:'明細CSV取込（共同変動費）',income:'給与・賞与の控除差額分析',life:'住宅・ライフプラン試算',spending:'通常変動費の支出ペース',settlement:'精算金額の計算根拠',fixed:'固定費・サブスク分析',asset:'資産増減と貯蓄目標',onesync:'OneDrive 暗号化バックアップ'};
const layout=async(page,label)=>{
 const result=await page.evaluate(()=>{
  const panel=document.getElementById('fixture-panel'),box=panel.getBoundingClientRect();
  const out=[...panel.querySelectorAll('input,button,select,summary')].filter(e=>{
   const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&(r.left<box.left-1||r.right>box.right+1);
  }).map(e=>e.getAttribute('aria-label')||e.textContent||e.tagName);
  return {overflow:document.documentElement.scrollWidth-innerWidth,panelOverflow:panel.scrollWidth-panel.clientWidth,out};
 });
 assert(result.overflow<=1&&result.panelOverflow<=1&&!result.out.length,label+' '+JSON.stringify(result));
};
const show=async(page,name,theme)=>{
 await page.evaluate(([n,t])=>window.syntheticUi.show(n,t),[name,theme]);
 const p=page.locator('[data-panel="'+name+'"]');
 await p.getByText(headings[name],{exact:false}).first().waitFor({state:'visible'});
 return p;
};
const patch=async(page,p)=>page.evaluate(v=>window.syntheticUi.patch(v),p);
const text=async(p,phrase)=>p.getByText(phrase,{exact:false}).first().waitFor({state:'visible'});
const absent=async(p,phrase)=>p.getByText(phrase,{exact:false}).first().waitFor({state:'hidden'});
const click=async(p,name)=>p.getByRole('button',{name,exact:true}).click();
const fill=async(p,label,value)=>p.getByLabel(label,{exact:true}).fill(value);
// Wrapped select labels can include nested option text in the accessible name.
// Use the visible label and require exactly one descendant select.
const select=async(p,label,value)=>{
 const control=p.locator('label').filter({hasText:label}).locator('select');
 await control.waitFor({state:'visible'});assert.equal(await control.count(),1,label);
 await control.selectOption(value);
};
async function queryFlow(page,theme){
 const p=await show(page,'query',theme),input=p.getByRole('textbox',{name:'家計への質問'}),go=p.getByRole('button',{name:'照会する',exact:true});
 assert(await go.isDisabled());
 await input.fill('先月の食費はいくら？');await go.click();await text(p,'¥900');
 await input.fill('今年のカテゴリ別合計');await absent(p,'¥900');await go.click();await text(p,'¥3,900');await text(p,'未取得・不正月');
 await patch(page,{loading:true});await text(p,'データ取得中です');await absent(p,'¥3,900');
 await patch(page,{loading:false});await text(p,'¥3,900');
 await click(p,'今月の食費はいくら？');await absent(p,'¥3,900');await go.click();await text(p,'¥0');
 await patch(page,{noRecords:true});await text(p,'未取得は0円として扱いません');await absent(p,'¥0');
 await input.fill('何を節約すればよい？');await go.click();await text(p,'指定してください');
 await layout(page,'query flow');
}
async function statementFlow(page,theme){
 const p=await show(page,'statement',theme);
 await click(p,'明細CSV取込（共同変動費）');
 const csv='日付,名称,金額\n2026-12-05,検証用新規,101\n2026-12-01,検証用共同費,3000\n2026-11-05,他月,200\n2026-12-06,返金,-50\n2026-12-07,重複,300\n2026-12-07,重複,300\n2026-12-32,異常,400';
 await p.getByLabel('明細CSVファイル',{exact:true}).setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await text(p,'7件読み込み');
 for(const [name,v] of [['取引日の列','0'],['名称の列','1'],['金額の列','2'],['支出の符号','positive'],['支払方法（選択行すべて）','共同口座（住信SBI）'],['カテゴリ（選択行すべて）','food'],['分担（選択行すべて）','half']])await select(p,name,v);
 await click(p,'プレビューを作成');
 for(const status of ['登録済み候補','対象月外','対象外符号・0円','CSV内重複','形式不正'])await text(p,status);
 const ready=p.getByRole('checkbox',{name:/検証用新規/});
 assert.equal(await p.locator('input[type=checkbox]:enabled').count(),1,'only one eligible row');
 await ready.check();
 const consent=p.getByRole('checkbox',{name:/選択行は未登録/}),save=p.getByRole('button',{name:'1件を登録',exact:true});
 assert(await save.isDisabled());await consent.check();assert(!(await save.isDisabled()));
 await patch(page,{changeBaseline:true});await text(p,'月次データが更新されました');assert(await save.isDisabled());
 assert.equal((await page.evaluate(()=>window.syntheticUi.state())).attempts,0);
 await click(p,'プレビューを作成');await ready.check();await consent.check();
 await patch(page,{failCommit:true});await save.click();await text(p,'登録完了を確認できません');
 assert.equal((await page.evaluate(()=>window.syntheticUi.state())).commits.length,0);
 await patch(page,{failCommit:false});await click(p,'プレビューを作成');await ready.check();await consent.check();
 await layout(page,'statement preview');
 await save.click();await text(p,'1件の登録を確認しました');
 const state=await page.evaluate(()=>window.syntheticUi.state());
 assert.equal(state.attempts,2);assert.equal(state.commits.length,1);
 const row=state.commits[0];assert.deepEqual([row.total,row.tocchan,row.sae,row.tax,row.name],[101,51,50,'inc','検証用新規']);
 assert.equal(await p.locator('input[type=checkbox]').count(),0);
}
async function incomeFlow(page,theme){
 const p=await show(page,'income',theme);await text(p,'¥30,000');
 await select(p,'比較する人','tocchan');
 const calc=p.getByRole('button',{name:'明細の内訳を照合する',exact:true});
 assert(await calc.isDisabled());
 for(const [name,v] of [['所得税の天引き（円）','5000'],['住民税の天引き（円）','3000'],['社会保険料等（円）','12000'],['その他天引き（円）','0'],['控除外の手取り増加（円）','0']])await fill(p,name,v);
 const consent=p.getByRole('checkbox',{name:/同じ支給分の明細/});await consent.check();await calc.click();await text(p,'入力額は一致しています');
 await fill(p,'所得税の天引き（円）','5001');await absent(p,'入力額は一致しています');assert(await calc.isDisabled());
 await consent.check();await calc.click();await text(p,'差が残っています');
 await layout(page,'income reconciliation');
 await select(p,'比較する人','sae');await absent(p,'差が残っています');assert(await calc.isDisabled());
 assert.equal(await p.getByLabel('所得税の天引き（円）',{exact:true}).inputValue(),'');
}
async function lifeFlow(page,theme){
 const p=await show(page,'life',theme);await click(p,'条件を比較する');await p.getByRole('alert').waitFor({state:'visible'});
 for(const [name,v] of [['試算期間（年・1～50）','1'],['現在の利用可能現金（円）','2000000'],['月の世帯手取り収入（円）','400000'],['住宅費を除く月間支出（円）','200000'],['現在の月額住居費（円）','80000'],['購入予定月','2027-03'],['物件価格（円）','1200000'],['頭金（円）','200000'],['購入時の諸費用（円）','100000'],['購入後の月間維持費（円）','20000'],['借入年利（%・固定）','0'],['借入期間（年）','1']])await fill(p,name,v);
 await p.getByRole('checkbox',{name:/住宅購入後は手取りが変わる/}).check();
 await fill(p,'購入後の月の世帯手取り収入（円）','350000');
 await p.getByRole('checkbox',{name:/検証用イベント/}).check();
 await click(p,'条件を比較する');await text(p,'¥83,333');await text(p,'¥250,000');await text(p,'金利が1ポイント高い場合');
 await p.getByText('年ごとの現金残高比較',{exact:true}).click();await p.locator('details[open]').getByText('2027-11',{exact:true}).waitFor({state:'visible'});
 await layout(page,'life result');
 await fill(p,'物件価格（円）','1300000');await absent(p,'期間終了時の現金残高');
}
async function reportsFlow(page,theme){
 let p=await show(page,'spending',theme);await text(p,'¥6,200');await patch(page,{missing:true});await text(p,'集計できません');
 p=await show(page,'settlement',theme);
 await click(p,'精算金額の計算根拠　▼');await text(p,'個人間の立替精算');
 await p.getByText('とっくんの立替明細（1件）',{exact:true}).click();await text(p,'検証用個人立替');await text(p,'¥400');
 await patch(page,{missing:true});await text(p,'照合できません');await absent(p,'個人間の立替精算');
 p=await show(page,'fixed',theme);await text(p,'¥120,000');await text(p,'+¥1,000');await p.getByText('前月からの変更 1件',{exact:true}).click();await text(p,'検証用固定費');
 await patch(page,{missing:true});await text(p,'集計できません');
 p=await show(page,'asset',theme);await text(p,'+¥12,000');await patch(page,{missing:true});await text(p,'全体の増減額を確定しません');await absent(p,'+¥12,000');
}
async function monitorFlow(page,theme){
 const p=await show(page,'onesync',theme);await text(p,'フォルダ権限がないため');await text(p,'OneDrive到達：未確認');
 assert.equal((await page.evaluate(()=>window.syntheticUi.state())).historyReads,0);
 await click(p,'この端末の保存履歴を点検');await text(p,'日次：1 / 30 日');await text(p,'週次：1 / 12 週');await text(p,'月次：1 / 24 ヶ月');
 await p.getByText('直近7日間の記録',{exact:true}).click();await text(p,'2026-12-18：要確認');await text(p,'2026-12-20：保存記録なし');await layout(page,'monitor history');
 assert.equal((await page.evaluate(()=>window.syntheticUi.state())).historyReads,1);
 await patch(page,{oldHistory:true});await click(p,'この端末の保存履歴を点検');await text(p,'アプリを更新してもう一度確認');await absent(p,'日次：1 / 30 日');
 await patch(page,{oldHistory:false,allowFile:true});await click(p,'この端末の保存履歴を点検');await text(p,'日次：1 / 30 日');
 await click(p,'最新の端末保存ファイルを照合');await text(p,'端末ファイルは保存時と一致しています。');
 await patch(page,{fileMismatch:true});await click(p,'最新の端末保存ファイルを照合');await text(p,'端末ファイルが保存時の記録と一致しません。');await layout(page,'monitor file check');
 // Rechecking a revoked temporary grant after permission approval must show
 // today's verified journal rather than repeating the urgent warning.
 await patch(page,{allowFile:false});await click(p,'この端末の保存履歴を点検');await text(p,'フォルダ権限がないため');
 await click(p,'アクセスを許可');await text(p,'本日の端末保存・復号照合済みです。');await absent(p,'フォルダ権限がないため');
 await patch(page,{allowFile:false});await click(p,'この端末の保存履歴を点検');
 await text(p,'本日の端末保存は完了しています。');await absent(p,'フォルダ権限がないため');
 const state=await page.evaluate(()=>window.syntheticUi.state());assert.equal(state.permissionGrants,1);assert.equal(state.permissionRechecks,1);
 await layout(page,'monitor verified with renewed permission required');
}
try{
 browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 for(const theme of ['dark','light'])for(const width of [320,412,720,1366]){
  const context=await browser.newContext({viewport:{width,height:850},locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block',reducedMotion:'reduce'});
  const errors=[],blocked=[];
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===origin&&req.method()==='GET'&&allowed.has(url.pathname)&&!url.search)return route.continue();
   blocked.push(url.origin);return route.abort('blockedbyclient');
  });
  try{
   const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin);await page.waitForFunction(()=>!!window.syntheticUi);
   for(const name of viewNames){await show(page,name,theme);await layout(page,theme+' '+width+' '+name);}
   console.log('PASS: nine-view layout '+theme+' '+width);
   if((theme==='dark'&&width===320)||(theme==='light'&&width===1366)){
    for(const flow of [queryFlow,statementFlow,incomeFlow,lifeFlow,reportsFlow,monitorFlow]){
     await flow(page,theme);console.log('PASS: actual React '+flow.name+' '+theme+' '+width);
    }
   }
   assert.deepEqual(errors,[],'browser page errors');
   assert(blocked.every(v=>v===origin),'unexpected external browser connection attempt');
  }finally{await context.close();}
 }
 console.log('PASS: 72 layout combinations and 12 interactive flow groups; synthetic UI only');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
