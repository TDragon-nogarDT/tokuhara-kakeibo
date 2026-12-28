// Whole-app acceptance: actual root, route state, reporting, and verified save.
// Test HTML is generated in memory only. No Firebase SDK session, real accounts,
// public deployment, production data or external network. Every write is scoped
// to a disposable, in-memory, synthetic December record and notification stamp.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {syntheticAcceptance} from './synthetic-acceptance.mjs';
import {publicModules} from './public-files.mjs';

const [root='.',driver,chrome,mode]=process.argv.slice(2);
assert(mode===undefined||mode==='--annual-only'||mode==='--yoy-only'||mode==='--budget-only'||mode==='--insights-only'||mode==='--year-boundary-only');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
let harness=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].find(m=>m[2].includes('function xde(')&&m[2].includes('function TkLocalQuery('))?.[2];
assert(harness,'Missing bundled app root');
function replaceOnce(before,after){
 assert(harness.split(before).length===2,'Review test adapter anchor: '+before);
 harness=harness.replace(before,()=>after);
}
const start=harness.indexOf('const Yue='),end=harness.indexOf(',K$=',start),authStart=harness.indexOf('function ac(){',end),authEnd=harness.indexOf('\nconst AI_PROXY_URL=',authStart);
assert(start>=0&&end>start&&authStart>end&&authEnd>authStart,'Review test adapter boundaries');
replaceOnce(harness.slice(authStart,authEnd),'function ac(){return {db:syntheticDb,auth:syntheticAuth}}');
replaceOnce(harness.slice(start,end),'const Yue={projectId:"synthetic-only",databaseURL:location.origin+"/synthetic-db"}');
replaceOnce('Rce(F.auth,re=>','syntheticObserve(F.auth,re=>');
replaceOnce('readSnapshot:(db,key)=>_O(ic(db,S0(key)))','readSnapshot:(db,key)=>syntheticSnapshot(key)');
replaceOnce('const snapshot=await _O(dest);','const snapshot=await syntheticSnapshot(__tkAddonKey);');
replaceOnce('const dest=ic(db,S0(__tkAddonKey));','const dest=null; /* synthetic bridge read only */');
replaceOnce('Sle(ic(F.db,S0(pr(month))),snapshot=>','syntheticSubscribe(pr(month),snapshot=>');
replaceOnce('Sle(ic(db,S0(Yh)),()=>refresh(),offline)','syntheticSubscribe(Yh,()=>refresh())');
replaceOnce('tkOneSyncRuntime.start();','/* Background backup is independently tested; deliberately not started here. */');
// Substitute only the runtime interface: the actual root notice and direct modal route are exercised.
replaceOnce('const tkOneSyncRuntime=createOneSyncRuntime({getProjectId:()=>Yue.projectId,requireSession:()=>tkRequireReadSession(),getSnapshot:()=>tkExportBackupSnapshot()});',`
let syntheticBackupHealth=null;const syntheticBackupListeners=new Set();
window.syntheticBackupAlert=message=>{syntheticBackupHealth=message;for(const fn of syntheticBackupListeners)fn()};
const tkOneSyncRuntime={getHealth:()=>syntheticBackupHealth,subscribeHealth:fn=>{syntheticBackupListeners.add(fn);return()=>syntheticBackupListeners.delete(fn)},
 available:()=>true,getScope:()=>'staging:synthetic',controller:()=>({status:async()=>({configured:false,enabled:false,slot:'2026-12-19',jobStatus:'not-attempted'})})};
`);
replaceOnce('t&&Notification.permission==="default"&&Notification.requestPermission()','/* No OS permission prompts in this synthetic test. */');
const ai=harness.match(/const AI_PROXY_URL="[^"]+";/g);
assert.equal(ai?.length,1);replaceOnce(ai[0],'const AI_PROXY_URL=location.origin+"/ai-forbidden";');
harness=`
if(location.hostname!=="127.0.0.1")throw Error("Synthetic test is loopback only");
window.APP_VERSION="synthetic-whole-app";
const syntheticDb={};
const syntheticAuth={authStateReady:async()=>{},currentUser:{uid:"synthetic-only",email:"tocchan@example.invalid",getIdToken:async()=>"synthetic-only"}};
window.__tokuharaAppCheckInternal={getToken:async()=>({token:"synthetic-only"})};
function syntheticObserve(auth,callback){let active=true;queueMicrotask(()=>{if(active)callback(auth.currentUser)});return()=>{active=false};}
async function syntheticSnapshot(key){
 const response=await fetch(tkCloudPathUrl(key,"synthetic-only"),{headers:{"X-Firebase-AppCheck":"synthetic-only"},cache:"no-store"});
 if(!response.ok)throw Error("Synthetic read rejected");
 const raw=await response.json();return {exists:()=>raw!==null,val:()=>raw};
}
function syntheticSubscribe(key,callback){let active=true;syntheticSnapshot(key).then(s=>{if(active)callback(s)});return()=>{active=false};}
`+harness;
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kakeibo-root-'));
try{
 const file=path.join(temp,'harness.mjs');fs.writeFileSync(file,harness);
 execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log('PASS: whole app module and isolated authentication/storage adapter syntax');
if(!driver)process.exit(0);

const {chromium}=await import(pathToFileURL(driver).href);
const fixture=syntheticAcceptance(),monthKey='tokuhara-month-'+(mode==='--year-boundary-only'?'2027-01':fixture.month)+'-v2',priorKey='tokuhara-month-'+fixture.prior+'-v2';
const dbPrefix='/synthetic-db/households/tokuhara_family_v1/data/';
const modules=new Set(publicModules.map(n=>'/'+n));
const styles=[...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(m=>'<style>'+m[1]+'</style>').join('');
const documentHtml='<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'<body><div id="root"></div><script type="module" src="/harness.mjs"></script></body></html>';
let records,revisions,writes,rejected,reads;
function reset(){
 records=new Map(Object.entries(fixture.data));records.set('tokuhara-asset-master-v1',JSON.stringify({...fixture.assets,setupComplete:true}));revisions=new Map();writes=[];rejected=[];reads=[];
}
reset();
const etag=key=>'"synthetic-'+(revisions.get(key)||0)+'"';
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const reply=(code,body,headers={})=>{res.writeHead(code,{'Cache-Control':'no-store',...headers});res.end(body);};
 if(req.method==='GET'&&url.pathname==='/nextphase.html'&&url.search==='?embedded=1')return reply(200,fs.readFileSync(path.join(root,'nextphase.html')),{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'"});
 if(req.method==='GET'&&!url.search){
  if(url.pathname==='/')return reply(200,documentHtml,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'"});
  if(url.pathname==='/harness.mjs')return reply(200,harness,{'Content-Type':'text/javascript; charset=utf-8'});
  if(modules.has(url.pathname))return reply(200,fs.readFileSync(path.join(root,url.pathname.slice(1))),{'Content-Type':'text/javascript; charset=utf-8'});
 }
 if(url.pathname===dbPrefix.slice(0,-1)+'.json'&&req.method==='GET'&&url.search==='?auth=synthetic-only'&&req.headers['x-firebase-appcheck']==='synthetic-only'){reads.push('root');return reply(200,JSON.stringify(Object.fromEntries(records)),{'Content-Type':'application/json',ETag:'"synthetic-root"'});}
 const key=url.pathname.startsWith(dbPrefix)&&url.pathname.endsWith('.json')?decodeURIComponent(url.pathname.slice(dbPrefix.length,-5)):null;
 if(!key||!/^[-a-zA-Z0-9_]+$/.test(key)||url.search!=='?auth=synthetic-only'||req.headers['x-firebase-appcheck']!=='synthetic-only'){
  rejected.push([req.method,url.pathname]);return reply(403,'forbidden');
 }
 const current=()=>JSON.stringify(records.get(key)??null);
 const headers={'Content-Type':'application/json',ETag:etag(key)};
 if(req.method==='GET'){reads.push(key);return reply(200,current(),headers);}
 if(req.method!=='PUT'||![monthKey,'tokuhara-last-update-v1','tokuhara-locked-v1'].includes(key)){
  rejected.push([req.method,key]);return reply(403,'read only');
 }
 if(req.headers['if-match']!==etag(key)){rejected.push(['ETag',key]);return reply(412,current(),headers);}
 let body='';for await(const chunk of req){body+=chunk;if(body.length>200000){rejected.push(['size',key]);return reply(413,'too large');}}
 try{
  const raw=JSON.parse(body);assert.equal(typeof raw,'string');JSON.parse(raw);
  records.set(key,raw);revisions.set(key,(revisions.get(key)||0)+1);writes.push(key);
  return reply(200,JSON.stringify(raw),{'Content-Type':'application/json',ETag:etag(key)});
 }catch{rejected.push(['JSON',key]);return reply(400,'bad data');}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const visible=(page,phrase,exact=false)=>page.getByText(phrase,{exact}).first().waitFor({state:'visible'});
const click=(page,name)=>page.getByRole('button',{name,exact:true}).first().click();
const select=async(page,label,value)=>{
 const control=page.locator('label').filter({hasText:label}).locator('select');
 await control.waitFor({state:'visible'});assert.equal(await control.count(),1,label);
 await control.selectOption(value);
};
const navigate=async(page,tab)=>{await page.locator('nav').getByRole('button',{name:tab,exact:true}).click();};
// The same interactive form UI serves joint and both personal scopes.
async function expenseDraft(page,kind){
 await page.clock.setFixedTime(new Date('2026-12-19T03:00:00Z'));
 await click(page,'＋ 支出を追加');
 const dialog=page.getByRole('dialog',{name:kind,exact:true});
 await dialog.waitFor({state:'visible'});
 const name=dialog.getByLabel('品目1 名称',{exact:true}),amount=dialog.getByLabel('品目1 金額',{exact:true});
 await dialog.getByLabel('店名・用途',{exact:true}).fill('合成フォーム確認');
 await name.fill('合成品目');await amount.fill('100');
 const category=dialog.getByRole('button',{name:/食費/,exact:false}).first();
 await category.click();assert.equal(await category.getAttribute('aria-pressed'),'true');
 await dialog.getByRole('button',{name:'品目1 税設定（内税）',exact:true}).click();
 await dialog.getByRole('button',{name:'品目1 税設定（外税10%）',exact:true}).waitFor();
 assert.equal(await amount.inputValue(),'100');
 assert(await dialog.getByRole('button',{name:'追加する（1件）',exact:true}).isEnabled());
 assert.equal(await dialog.getByRole('button',{name:'個別指定',exact:true}).count(),kind==='共同費'?1:0);
 // Production row IDs use Date.now(); advance the frozen synthetic clock before adding a row.
 await page.clock.setFixedTime(new Date('2026-12-19T03:00:00.001Z'));
 await dialog.getByRole('button',{name:'＋ 品目を追加',exact:true}).click();
 await dialog.getByLabel('品目2 名称',{exact:true}).waitFor();
 await dialog.getByRole('button',{name:'品目2 を削除',exact:true}).click();
 await dialog.getByLabel('品目2 名称',{exact:true}).waitFor({state:'hidden'});
 assert.equal(await name.inputValue(),'合成品目');
 await dialog.getByRole('button',{name:'閉じる',exact:true}).click();
 await dialog.waitFor({state:'hidden'});
}
const monthSelect=page=>page.locator('select').filter({has:page.locator('option[value="2026-12"]')}).first();
const query=async(page,expected)=>{
 await navigate(page,'レポート');await click(page,'照会');
 await visible(page,'家計照会');
 await page.getByRole('textbox',{name:'家計への質問'}).fill('選択月の食費はいくら？');
 await click(page,'照会する');await visible(page,expected,true);
};
try{
 browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 for(const width of [412,1366]){
  reset();
  if(mode==='--year-boundary-only'){
   const oldMaster={...fixture.master,_personalRecurringStartMonths:{tocchan:{'test-recurring':'2026-01'},sae:{}}};
   const oldRecurring=oldMaster.personalRecurring.tocchan[0],newRecurring={...oldRecurring,id:'new-recurring',name:'2027年開始定期費',total:2000};
   const newMaster={...oldMaster,fixedExpenses:oldMaster.fixedExpenses.map(r=>({...r,name:'2027年固定費',total:12000,tocchan:6000,sae:6000})),personalRecurring:{tocchan:[oldRecurring,newRecurring],sae:[]},_personalRecurringStartMonths:{tocchan:{'test-recurring':'2026-01','new-recurring':'2027-01'},sae:{}},_personalRecurringEndMonths:{tocchan:{'test-recurring':'2027-01'},sae:{}}};
   const seed=(m,master,income,bonus,recurring)=>{
    const joint={...fixture.joint,_masterSnapshot:master,variableExpenses:fixture.joint.variableExpenses.map(r=>({...r,date:m+r.date.slice(7),name:r.name+' '+m}))};
    records.set('tokuhara-month-'+m+'-v2',JSON.stringify(joint));
    records.set('personal_'+m+'_tocchan',JSON.stringify({...fixture.personalA,income,bonus,expenses:fixture.personalA.expenses.map(r=>({...r,date:m+r.date.slice(7)})),_recurringSnapshot:recurring}));
    records.set('personal_'+m+'_sae',JSON.stringify({...fixture.personalB,_recurringSnapshot:[]}));
   };
   for(let i=1;i<=12;i++)seed('2026-'+String(i).padStart(2,'0'),oldMaster,120000,10000,[oldRecurring]);
   seed('2027-01',oldMaster,130000,0,[oldRecurring]); // Deliberately stale snapshots while current-month live master is new.
   records.set('tokuhara-master-v2',JSON.stringify(newMaster));
   records.set('tokuhara-locked-v1',JSON.stringify(['2026-12']));
   records.set('tokuhara-asset-2027-01-v1',JSON.stringify({month:'2027-01',balances:{'test-deposit':70000,'test-loan':17000}}));
  }
  if(mode==='--budget-only')records.set('tokuhara-master-v2',JSON.stringify({...fixture.master,budgets:{food:3000,other:10000,dining:0}}));
  if(mode==='--insights-only'){
   // Keep October in the same account scope but intentionally leave its balances missing.
   records.set('tokuhara-asset-master-v1',JSON.stringify({...fixture.assets,setupComplete:true,accounts:fixture.assets.accounts.map(a=>({...a,startMonth:'2026-10'}))}));
   // Synthetic corrupt next-month record: fail closed, never show previous month as new.
   records.set('tokuhara-month-2027-01-v2',JSON.stringify({variableExpenses:null}));
   for(let i=1;i<=11;i++){
    const m='2026-'+String(i).padStart(2,'0'),oldMaster={...fixture.master,fixedExpenses:fixture.master.fixedExpenses.map(r=>({...r,total:9000,tocchan:4500,sae:4500}))};
    records.set('tokuhara-month-'+m+'-v2',JSON.stringify({...fixture.joint,_masterSnapshot:oldMaster,variableExpenses:[{...fixture.joint.variableExpenses[0],name:'検証用共同費 '+m,date:m+'-01',total:1000,tocchan:500,sae:500,rawAmt:'1000'}]}));
    records.set('personal_'+m+'_tocchan',JSON.stringify({...fixture.personalA,bonus:0,expenses:fixture.personalA.expenses.map(r=>({...r,date:m+'-03'})),_recurringSnapshot:[]}));
    records.set('personal_'+m+'_sae',JSON.stringify({...fixture.personalB,_recurringSnapshot:[]}));
   }
  }
  if(mode==='--yoy-only'){
   const current='2026-11',prior='2025-11';
   for(const m of [current,prior]){
    records.set('tokuhara-month-'+m+'-v2',JSON.stringify({...fixture.joint,_masterSnapshot:fixture.master,variableExpenses:m===prior?[]:fixture.joint.variableExpenses}));
    records.set('personal_'+m+'_tocchan',JSON.stringify({...fixture.personalA,income:m===prior?100000:120000,_recurringSnapshot:[]}));
    records.set('personal_'+m+'_sae',JSON.stringify({...fixture.personalB,_recurringSnapshot:[]}));
   }
  }
  const context=await browser.newContext({viewport:{width,height:850},locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block',reducedMotion:'reduce'});
  const errors=[],blocked=[];
  let historyReleased=!!mode,releaseHistory;const historyGate=new Promise(resolve=>{releaseHistory=()=>{historyReleased=true;resolve();}});
  if(historyReleased)releaseHistory();
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   const asset=url.origin===origin&&req.method()==='GET'&&!url.search&&(url.pathname==='/'||url.pathname==='/harness.mjs'||modules.has(url.pathname));
   const synthetic=url.origin===origin&&(url.pathname.startsWith(dbPrefix)||url.pathname===dbPrefix.slice(0,-1)+'.json')&&url.search==='?auth=synthetic-only'&&['GET','PUT'].includes(req.method());
   const addon=url.origin===origin&&req.method()==='GET'&&url.pathname==='/nextphase.html'&&url.search==='?embedded=1';
   if(!historyReleased&&synthetic&&req.method()==="GET"&&url.pathname===dbPrefix+priorKey+".json")await historyGate;
   if(asset||synthetic||addon)return route.continue();
   if(url.origin!==origin)blocked.push(url.origin);
   return route.abort('blockedbyclient');
  });
  try{
   const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
   await page.clock.setFixedTime(new Date(mode==='--year-boundary-only'?'2027-01-05T03:00:00Z':'2026-12-19T03:00:00Z'));
   await page.goto(origin);
   if(!mode){
    await visible(page,'過去月の推移・累計を読み込み中…',true);
    await visible(page,'家族全体の収支');await visible(page,'¥230,000',true);await visible(page,'¥15,300',true);await visible(page,'¥214,700',true);
    assert.equal(await page.getByText('共同変動費の推移（記録済み月）',{exact:true}).count(),0,'history chart must wait for the held read');
    assert(!reads.includes('tokuhara-init-v2'),'empty legacy initialization must not be read');
    assert.equal(writes.length,0);
    releaseHistory();
    await visible(page,'共同変動費の推移（記録済み月）',true);
    await page.getByText('過去月の推移・累計を読み込み中…',{exact:true}).waitFor({state:'hidden'});
    await visible(page,'¥214,700',true);
    console.log('PASS: selected-month values before delayed history, no partial history, same values after completion '+width);
   }
   if(mode==='--year-boundary-only'){
    const before=new Map(records),jan='2027-01',dec='2026-12';
    await monthSelect(page).waitFor();assert.equal(await monthSelect(page).inputValue(),jan);
    await visible(page,'家族全体の収支');await visible(page,'¥211,700',true);
    await navigate(page,'レポート');await click(page,'年間');
    await visible(page,'2027年 家族全体の収支');await visible(page,'比較可能 1 / 1 ヶ月');
    const forecast=page.getByRole('region',{name:'年間収支の着地予測'});
    const projected=forecast.getByText('+¥2,463,400',{exact:true});await projected.first().waitFor();assert.equal(await projected.count(),2,'January has zero elapsed months: year-end and projected totals agree');
    await forecast.getByText('2026-10〜2026-12',{exact:false}).waitFor();
    await click(page,'前年比を表示');await visible(page,'比較対象 0 / 0 ヶ月',true);
    await click(page,'資産');const flow=page.getByRole('region',{name:'家計収支と純資産増減'});
    await flow.getByText('+¥11,000',{exact:true}).waitFor();
    await flow.getByText('+¥211,700',{exact:true}).waitFor();
    await monthSelect(page).selectOption(dec);
    await flow.getByText('+¥12,000',{exact:true}).waitFor();
    await flow.getByText('+¥214,700',{exact:true}).waitFor();
    await click(page,'年間');await visible(page,'2026年 家族全体の収支');await visible(page,'比較可能 12 / 12 ヶ月');
    await visible(page,'¥2,576,400',true);
    await navigate(page,'共同費');await page.locator('.tk-month-close-control').getByRole('button',{name:'締めを解除',exact:true}).waitFor();
    assert(await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).isDisabled());
    await click(page,'🏠 固定費');await visible(page,'検証用固定費',true);
    assert.equal(await page.getByText('2027年固定費',{exact:true}).count(),0);
    await navigate(page,'個人費');await visible(page,'検証用定期費',true);
    assert.equal(await page.getByText('2027年開始定期費',{exact:true}).count(),0);
    assert(await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).isDisabled());
    await monthSelect(page).selectOption(jan);
    await visible(page,'2027年開始定期費',true);
    assert.equal(await page.getByText('検証用定期費',{exact:true}).count(),0);
    await navigate(page,'共同費');await click(page,'🏠 固定費');await visible(page,'2027年固定費',true);
    await click(page,'💳 変動費');await click(page,'明細CSV取込（共同変動費）');
    await page.getByLabel('明細CSVファイル',{exact:true}).setInputFiles({name:'year-boundary.csv',mimeType:'text/csv',buffer:Buffer.from('日付,名称,金額\n2027-01-05,年初登録試験,101\n2026-12-31,旧年対象外,999')});
    await visible(page,'2件読み込み');
    for(const [label,value] of [['取引日の列','0'],['名称の列','1'],['金額の列','2'],['支出の符号','positive'],['支払方法（選択行すべて）','共同口座（住信SBI）'],['カテゴリ（選択行すべて）','food'],['分担（選択行すべて）','half']])await select(page,label,value);
    await click(page,'プレビューを作成');await visible(page,'対象月外');
    await page.getByRole('checkbox',{name:/年初登録試験/}).check();await page.getByRole('checkbox',{name:/選択行は未登録/}).check();
    await click(page,'1件を登録');await visible(page,'1件の登録を確認しました');
    const saved=JSON.parse(records.get(monthKey));
    const row=saved.variableExpenses.find(r=>r.name==='年初登録試験');
    assert.deepEqual([row.date,row.total,row.tocchan,row.sae],['2027-01-05',101,51,50]);
    assert(!saved.variableExpenses.some(r=>r.name==='旧年対象外'));
    assert.equal(writes.filter(k=>k===monthKey).length,1);
    for(const [k,v] of before)if(![monthKey,'tokuhara-last-update-v1','_write_epoch_v1'].includes(k))assert.equal(records.get(k),v,k+' unchanged');
    await page.reload();await monthSelect(page).waitFor();assert.equal(await monthSelect(page).inputValue(),jan);
    await query(page,'¥3,901');
    // Explicitly close January with stale saved snapshots; the live master
    // remains unchanged and the closing snapshot must equal the current display.
    const beforeClose=new Map(records),aKey='personal_'+jan+'_tocchan',bKey='personal_'+jan+'_sae',lk='tokuhara-locked-v1';
    const previousJoint=JSON.parse(beforeClose.get(monthKey)),previousPersonal=JSON.parse(beforeClose.get(aKey));
    assert.equal(previousJoint._masterSnapshot.fixedExpenses[0].total,10000);
    assert.equal(previousPersonal._recurringSnapshot[0].total,1000);
    await page.locator('.tk-month-close-control').getByRole('button',{name:'この月を締める',exact:true}).click();
    await click(page,'月全体を締める');
    await page.locator('.tk-month-close-control').getByRole('button',{name:'締めを解除',exact:true}).waitFor();
    const closedJoint=JSON.parse(records.get(monthKey)),closedPersonal=JSON.parse(records.get(aKey));
    assert.equal(closedJoint._masterSnapshot.fixedExpenses[0].total,12000);
    assert.equal(closedPersonal._recurringSnapshot[0].total,2000);
    assert.deepEqual(closedJoint.variableExpenses,previousJoint.variableExpenses);
    assert.deepEqual(closedJoint.fixedOverrides,previousJoint.fixedOverrides);
    assert.deepEqual(closedPersonal,{...previousPersonal,_recurringSnapshot:closedPersonal._recurringSnapshot});
    assert.deepEqual(JSON.parse(records.get(lk)),[dec,jan]);
    for(const [k,v] of beforeClose)if(![monthKey,aKey,lk,'_write_epoch_v1'].includes(k))assert.equal(records.get(k),v,k+' unchanged on close');
    assert.equal(records.get(bKey),beforeClose.get(bKey));
    const afterClose=new Map(records),writeCount=writes.length;
    // Advance into February and verify January is now an eligible same-month pair.
    await page.clock.setFixedTime(new Date('2027-02-01T03:00:00Z'));
    await page.reload();await monthSelect(page).waitFor();
    await monthSelect(page).selectOption(jan);
    await navigate(page,'レポート');await click(page,'年間');await visible(page,'2027年 家族全体の収支');
    await click(page,'前年比を表示');await visible(page,'比較対象 1 / 1 ヶ月',true);
    await navigate(page,'共同費');await click(page,'🏠 固定費');await visible(page,'2027年固定費',true);
    await page.locator('.tk-month-close-control').getByRole('button',{name:'締めを解除',exact:true}).waitFor();
    await navigate(page,'個人費');await visible(page,'2027年開始定期費',true);
    assert.equal(writes.length,writeCount,'year rollover must not write records');
    assert.deepEqual(records,afterClose,'all records unchanged after rollover');
    assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS: year boundary, prior snapshots and close lock, January forecast, assets, same-month comparison, isolated January save '+width);
    continue;
   }
   await monthSelect(page).waitFor({state:'visible'});assert.equal(await monthSelect(page).inputValue(),fixture.month);
   await visible(page,'家族全体の収支');await visible(page,'¥230,000',true);await visible(page,'¥15,300',true);await visible(page,'¥214,700',true);
   if(mode==='--insights-only'){
    const before=new Map(records);
    await navigate(page,'レポート');await click(page,'月次');
    const review=page.getByRole('region',{name:'支出の見直し候補'});
    await review.getByText('+¥2,800',{exact:true}).first().waitFor({state:'visible'});
    await review.getByText('+¥12,000/年',{exact:false}).waitFor({state:'visible'});
    await review.getByText('2026-09〜2026-11・4か月とも19日まで',{exact:false}).waitFor({state:'visible'});
    await click(page,'年間');const forecast=page.getByRole('region',{name:'年間収支の着地予測'});
    await forecast.getByText('+¥2,519,200',{exact:true}).waitFor({state:'visible'});
    await forecast.getByText('当月は登録済み給与・賞与',{exact:false}).waitFor({state:'visible'});
    await click(page,'資産');const flow=page.getByRole('region',{name:'家計収支と純資産増減'});
    await flow.getByText('+¥214,700',{exact:true}).waitFor({state:'visible'});
    await flow.getByText('+¥12,000',{exact:true}).waitFor({state:'visible'});
    await page.getByRole('button',{name:'テーマ切替',exact:true}).first().click();
    await flow.getByText('+¥12,000',{exact:true}).waitFor({state:'visible'});
    const tabs=page.getByRole('group',{name:'レポートの種類'});
    const active=async label=>{assert.equal(await tabs.getByRole('button',{name:label,exact:true}).getAttribute('aria-pressed'),'true');};
    // Pause the selected month's synthetic GET to exercise the actual loading state.
    // No old values are allowed to remain visible under the next month's label.
    let unblock;const gate=new Promise(resolve=>unblock=resolve);
    const held=url=>url.origin===origin&&url.pathname.endsWith('/tokuhara-month-2026-11-v2.json');
    const handler=async route=>{await gate;await route.fallback();};
    await context.route(held,handler);
    try{
     await monthSelect(page).selectOption('2026-11');
     await page.getByRole('status').filter({hasText:'対象月を読み込み中…'}).waitFor({state:'visible'});
     await active('資産');
     assert.equal(await flow.count(),0,'old asset report must be unmounted while the new month loads');
    }finally{unblock();await context.unroute(held,handler);}
    await flow.getByText('当月・前月の残高が未入力または比較できません。',{exact:true}).waitFor({state:'visible'});
    await active('資産');
    assert.equal(await flow.getByText('+¥12,000',{exact:true}).count(),0);
    await monthSelect(page).selectOption('2026-10');
    await flow.getByText('口座構成が変わったため、同一範囲の純資産増減として比較しません。',{exact:true}).waitFor({state:'visible'});
    await active('資産');
    await click(page,'年間');
    await forecast.getByText('+¥2,519,200',{exact:true}).waitFor({state:'visible'});
    await monthSelect(page).selectOption('2026-09');
    await forecast.getByText('+¥2,519,200',{exact:true}).waitFor({state:'visible'});
    await active('年間');
    await click(page,'照会');await visible(page,'家計照会');
    await monthSelect(page).selectOption('2026-12');
    await visible(page,'家計照会');await active('照会');
    await page.getByRole('textbox',{name:'家計への質問'}).fill('選択月の食費はいくら？');
    await click(page,'照会する');await visible(page,'¥3,800',true);
    await click(page,'月次');
    await review.getByText('+¥2,800',{exact:true}).first().waitFor({state:'visible'});
    await monthSelect(page).selectOption('2026-11');
    await review.getByText('2026-08〜2026-10',{exact:false}).waitFor({state:'visible'});
    await active('月次');
    await monthSelect(page).selectOption('2027-01');
    await page.getByRole('status').filter({hasText:'対象月のデータを読み込めませんでした。'}).waitFor({state:'visible'});
    assert.equal(await review.count(),0,'invalid selected record must not display stale values');
    await active('月次');
    await monthSelect(page).selectOption('2026-12');
    await review.getByText('+¥2,800',{exact:true}).first().waitFor({state:'visible'});
    assert.equal(writes.length,0,'RC20 insights must be read-only');
    assert.deepEqual(records,before,'RC20 leaves every record unchanged');
    assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS: RC21 all report tabs preserved, RC20 insights, delayed read without stale values, no writes/external requests '+width);
    continue;
   }
   if(mode==='--budget-only'){
    await navigate(page,'共同費');
    await click(page,'💳 変動費');
    const panel=page.getByRole('region',{name:'共同変動費の予算・実績'});
    await panel.getByText('¥3,800',{exact:true}).first().waitFor({state:'visible'});
    await panel.getByText('¥13,000',{exact:true}).waitFor({state:'visible'});
    await panel.getByText('1件',{exact:true}).waitFor({state:'visible'});
    await panel.getByText('カテゴリ別の予算・実績（超過優先）',{exact:true}).click();
    await panel.getByText('超過 ¥800',{exact:true}).waitFor({state:'visible'});
    await navigate(page,'レポート');await click(page,'月次');
    await panel.getByText('¥13,000',{exact:true}).waitFor({state:'visible'});
    await monthSelect(page).selectOption(fixture.prior);
    await panel.getByText('当時の予算記録がないため実績のみ表示します。現在の予算は遡及適用しません。',{exact:true}).waitFor({state:'visible'});
    assert.equal(await panel.getByText('¥13,000',{exact:true}).count(),0);
    assert.equal(writes.length,0,'budget comparison must be read only');
    assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS: budget comparison, per-category excess and historical record limit, shared and report routes, read-only '+width);
    continue;
   }
   if(mode==='--yoy-only'){
    await navigate(page,'レポート');await click(page,'年間');
    await visible(page,'比較可能 2 / 12 ヶ月');
    await click(page,'前年比を表示');await visible(page,'比較対象 1 / 11 ヶ月',true);
    const panel=page.locator('section').filter({has:page.getByText('前年比・支出傾向（同月比較）',{exact:true})}).last();
    const incomeRow=panel.getByText('手取り収入',{exact:true}).locator('..');
    await incomeRow.getByText('¥210,000',{exact:true}).waitFor({state:'visible'});
    await incomeRow.getByText('¥230,000',{exact:true}).waitFor({state:'visible'});
    assert((await incomeRow.innerText()).includes('+¥20,000'));
    const spendingRow=panel.getByText('支出純額',{exact:true}).locator('..');
    assert((await spendingRow.innerText()).includes('+¥3,800'));
    await visible(page,'品目別の増減（変動費）',true);
    await page.locator('summary').filter({hasText:'比較対象外の理由'}).click();
    await visible(page,'2026-12：当月は途中経過のため対象外',true);
    assert.equal(writes.length,0,'comparison must be read only');
    assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS: prior-year same-month comparison, category and exclusion UI, read-only '+width);
    continue;
   }
   if(mode==='--annual-only'){
    await navigate(page,'レポート');await click(page,'年間');
    await visible(page,'2026年 家族全体の収支');await visible(page,'比較可能 1 / 12 ヶ月');
    await visible(page,'¥214,700',true);await visible(page,'93.3%',true);
    await visible(page,'支出の内訳（対象月のみ）');await visible(page,'家族の品目別分類（対象月の変動費）');
    await visible(page,'共同固定費',true);await visible(page,'¥3,800',true);
    await page.locator('summary').filter({hasText:'月別収支・対象外の理由'}).click();
    await visible(page,'2026-12（当月・途中）');await visible(page,'共同費記録・固定費設定不足');
    await click(page,'前年比を表示');await visible(page,'比較対象 0 / 11 ヶ月',true);
    await visible(page,'比較可能な同月がありません。',true);
    await click(page,'月次');await visible(page,'家族全体の収支');
    assert.equal(writes.length,0,'annual report must be read only');
    assert.deepEqual(rejected,[],'unexpected annual synthetic HTTP operation');
    assert.deepEqual(errors,[],'annual browser errors');assert.deepEqual(blocked,[],'unexpected annual external requests');
    console.log('PASS: annual income/spending/balance-rate, category and monthly coverage, read-only browser '+width);
    continue;
   }
   const alertButton=page.getByRole('button',{name:'OneDrive設定を開く',exact:true});
   assert.equal(await alertButton.count(),0);
   await page.evaluate(()=>window.syntheticBackupAlert('フォルダ権限がないため、自動保存を実行できません。'));
   await visible(page,'バックアップ要確認');await alertButton.click();
   await visible(page,'OneDrive 暗号化バックアップ');await visible(page,'自動バックアップ設定');
   await page.getByRole('button',{name:'✕',exact:true}).last().click();
   await page.evaluate(()=>window.syntheticBackupAlert(null));await alertButton.waitFor({state:'hidden'});
   assert.equal(writes.length,0,'notice must not write household data');
   await navigate(page,'共同費');await visible(page,'検証用共同費',true);await visible(page,'検証用個人立替',true);
   await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).waitFor({state:'visible'});
   await expenseDraft(page,'共同費');
   const rowAction=page.getByRole('button',{name:'検証用共同費の操作',exact:true});await rowAction.click();
   await visible(page,'編集',true);await visible(page,'削除',true);await rowAction.click();
   await click(page,'🏠 固定費');await visible(page,'検証用固定費',true);
   await page.getByRole('button',{name:'＋ 項目を追加',exact:true}).waitFor({state:'visible'});
   await click(page,'💳 変動費');
   await navigate(page,'個人費');await visible(page,'検証用個人費',true);await visible(page,'検証用定期費',true);await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).waitFor({state:'visible'});
   await expenseDraft(page,'個人費');
   assert.equal(writes.length,0,'cancelled joint/personal drafts do not write');
   await navigate(page,'管理');await visible(page,'振込管理');
   await navigate(page,'レポート');await visible(page,'家族全体の収支');await visible(page,'¥214,700',true);
   await click(page,'年間');await visible(page,'2026年 家族全体の収支');await visible(page,'比較可能 1 / 12 ヶ月');await visible(page,'¥214,700',true);await visible(page,'収支差額率');await visible(page,'支出の内訳（対象月のみ）');await visible(page,'家族の品目別分類（対象月の変動費）');await visible(page,'93.3%',true);
   await visible(page,'給与・賞与の年収（支給年基準）');
   await click(page,'月次');await visible(page,'家族全体の収支');
   await click(page,'資産');await visible(page,'純資産 12か月推移');await visible(page,'¥42,000',true);
   await click(page,'資産の残高入力・設定を開く');await visible(page,'残高を保存',true);await visible(page,'検証用預金',true);
   await click(page,'📊 年収・税金');await visible(page,'2026年分');await visible(page,'年間サマリー');await page.locator('summary').filter({hasText:'従来の年収・月別明細集計'}).click();await click(page,'この年の年収を集計する');await visible(page,'給与・賞与の控除差額分析');
   await navigate(page,'管理');await click(page,'🧾 立替・寄附');
   const iframe=page.locator('#tokuhara-nextphase-frame'),frame=page.frameLocator('#tokuhara-nextphase-frame');
   await frame.getByText('立替・会社精算管理',{exact:true}).waitFor({state:'visible'});
   await frame.getByRole('button',{name:'🏡 ふるさと納税',exact:true}).click();
   const municipality=frame.locator('input[name="municipality"]');
   await municipality.fill('入力途中テスト');
   const themeBefore=await frame.locator('html').getAttribute('data-theme');
   await page.getByRole('button',{name:'テーマ切替',exact:true}).first().click();
   await frame.locator('html[data-theme="'+(themeBefore==='light'?'dark':'light')+'"]').waitFor();
   assert.equal(await municipality.inputValue(),'入力途中テスト','theme switch retains draft');
   await page.waitForFunction(()=>{const f=document.querySelector('#tokuhara-nextphase-frame');return f&&f.clientHeight>=f.contentDocument.body.getBoundingClientRect().height-2});
   assert.equal(await frame.locator('button[data-tab="donations"]').getAttribute('aria-pressed'),'true');
   assert.equal(writes.length,0,'report navigation, theme and inspection must not write');
   console.log('PASS: unified actions, assets and annual report navigation, add-on theme and responsive height '+width);
   await query(page,'¥3,800');
   console.log('PASS: root navigation, personal and fixed records, actual report query '+width);
   await navigate(page,'共同費');await click(page,'明細CSV取込（共同変動費）');
   const csv='日付,名称,金額\n2026-12-05,総合試験新規,101\n2026-12-01,検証用共同費,3000\n2026-11-05,他月,200';
   await page.getByLabel('明細CSVファイル',{exact:true}).setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
   await visible(page,'3件読み込み');
   for(const [label,value] of [['取引日の列','0'],['名称の列','1'],['金額の列','2'],['支出の符号','positive'],['支払方法（選択行すべて）','共同口座（住信SBI）'],['カテゴリ（選択行すべて）','food'],['分担（選択行すべて）','half']])await select(page,label,value);
   await click(page,'プレビューを作成');await visible(page,'登録済み候補');await visible(page,'対象月外');
   await page.getByRole('checkbox',{name:/総合試験新規/}).check();await page.getByRole('checkbox',{name:/選択行は未登録/}).check();
   await click(page,'1件を登録');await visible(page,'1件の登録を確認しました');await visible(page,'総合試験新規',true);
   const updated=JSON.parse(records.get(monthKey)),row=updated.variableExpenses.find(r=>r.name==='総合試験新規');
   assert.equal(updated.variableExpenses.length,3);
   assert.deepEqual([row.total,row.tocchan,row.sae,row.date],[101,51,50,'2026-12-05']);
   assert.equal(updated.__tkMonthHistoryV1.length,1);
   assert.equal(writes.filter(k=>k===monthKey).length,1);
   assert.equal(records.get(priorKey),fixture.data[priorKey]);
   assert.equal(records.get('tokuhara-master-v2'),fixture.data['tokuhara-master-v2']);
   await query(page,'¥3,901');
   console.log('PASS: real root CSV save, CAS and history, report reflects new record '+width);
   await navigate(page,'共同費');await monthSelect(page).selectOption(fixture.prior);
   await page.getByText('総合試験新規',{exact:true}).first().waitFor({state:'hidden'});
   await query(page,'¥0');
   await navigate(page,'共同費');await monthSelect(page).selectOption(fixture.month);await visible(page,'総合試験新規',true);
   await page.reload();await monthSelect(page).waitFor({state:'visible'});
   await navigate(page,'共同費');await visible(page,'総合試験新規',true);
   await query(page,'¥3,901');
   // Close the selected month. Only snapshot fields and registry may change.
   const closeControl=page.locator('.tk-month-close-control');
   const beforeClose=new Map(records);
   await closeControl.getByRole('button',{name:'この月を締める',exact:true}).click();
   await click(page,'月全体を締める');
   await closeControl.getByRole('button',{name:'締めを解除',exact:true}).waitFor();
   assert.deepEqual(JSON.parse(records.get('tokuhara-locked-v1')),[fixture.month]);
   for(const [key,value] of beforeClose){
    if(['tokuhara-locked-v1','_write_epoch_v1'].includes(key))continue;
    if(key==='personal_'+fixture.month+'_tocchan'||key==='personal_'+fixture.month+'_sae'){
     const actual=JSON.parse(records.get(key)),p=key.endsWith('tocchan')?'tocchan':'sae';
     assert.deepEqual(actual,{...JSON.parse(value),_recurringSnapshot:fixture.master.personalRecurring[p]});
    }else assert.equal(records.get(key),value,key+' unchanged');
   }
   await navigate(page,'共同費');
   assert(await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).isDisabled());
   assert.equal(await page.getByRole('button',{name:'検証用共同費の操作',exact:true}).count(),0);
   await click(page,'🏠 固定費');
   assert.equal(await page.getByRole('button',{name:'＋ 項目を追加',exact:true}).count(),0);
   await navigate(page,'個人費');
   assert(await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).isDisabled());
   assert.equal(await page.getByRole('button',{name:'検証用個人費の操作',exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:/使う月の収入を(修正|入力)/}).count(),0);
   await navigate(page,'管理');await visible(page,'振込管理');
   for(const input of await page.locator('input[type=date]').all())assert(await input.isDisabled());
   await click(page,'💼 資産');await visible(page,'残高を保存',true);
   assert(await page.getByRole('button',{name:'残高を保存',exact:true}).isDisabled());
   await query(page,'¥3,901');
   await page.reload();await closeControl.getByRole('button',{name:'締めを解除',exact:true}).waitFor();
   await monthSelect(page).selectOption(fixture.prior);
   await closeControl.getByRole('button',{name:'この月を締める',exact:true}).waitFor();
   await navigate(page,'共同費');await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).waitFor();
   assert(await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).isEnabled());
   await monthSelect(page).selectOption(fixture.month);await closeControl.getByRole('button',{name:'締めを解除',exact:true}).click();
   await click(page,'月締めを解除する');
   await closeControl.getByRole('button',{name:'この月を締める',exact:true}).waitFor();
   assert.deepEqual(JSON.parse(records.get('tokuhara-locked-v1')),[]);
   assert.equal(writes.filter(k=>k==='tokuhara-locked-v1').length,2);
   assert(await page.getByRole('button',{name:'＋ 支出を追加',exact:true}).isEnabled());
   console.log('PASS: month close, all tab permissions, read-only reporting, reload, month isolation and reopen '+width);
   assert.equal(writes.filter(k=>k===monthKey).length,1,'reload and month change are read-only');
   assert(reads.includes(priorKey)&&reads.includes(monthKey));
   assert.deepEqual(rejected,[],'unexpected synthetic HTTP operation');
   assert.deepEqual(errors,[],'whole app browser errors');assert.deepEqual(blocked,[],'unexpected external requests');
   console.log('PASS: month isolation, reload persistence and network boundaries '+width);
  }finally{releaseHistory();await context.close();}
 }
 console.log(mode==='--year-boundary-only'?'PASS: year-boundary acceptance on mobile and desktop, synthetic data only':mode==='--insights-only'?'PASS: RC21 report navigation and insights on mobile and desktop, synthetic data only':mode==='--budget-only'?'PASS: budget acceptance on mobile and desktop, synthetic data only':mode==='--yoy-only'?'PASS: year-over-year acceptance on mobile and desktop, synthetic data only':mode==='--annual-only'?'PASS: annual report acceptance on mobile and desktop, synthetic data only':'PASS: whole app acceptance on mobile and desktop, synthetic data only');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
