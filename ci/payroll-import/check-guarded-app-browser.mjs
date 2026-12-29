// Actual integrated guarded bundle, isolated browser, synthetic loopback server.
// Complements (does not replace) actual Firebase Rules/REST emulator tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const [candidate,driver,chrome,stagePublic]=process.argv.slice(2);
assert(candidate&&driver&&chrome);
assert(fs.existsSync(path.join(candidate,'GUARDED-DEVELOPMENT-ONLY.txt'))||(stagePublic&&fs.readFileSync(path.join(candidate,'index.html'),'utf8').includes('function tkPayrollReleaseAllowed(')),'Guarded source and isolated staging build required');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'guarded-release-'));
try{
 fs.cpSync(candidate,temp,{recursive:true});
 let script=fs.readFileSync(path.join(temp,'ci/check-app-flow-browser.mjs'),'utf8');
 const replace=(a,b)=>{assert.equal(script.split(a).length,2,'Review guarded browser anchor: '+a.slice(0,100));script=script.replace(a,()=>b);};
 const manualOnly=fs.readFileSync(path.join(candidate,'index.html'),'utf8').includes('createMonthlyIncomeEditor(A,u,null)');
 const version=fs.readFileSync(path.join(candidate,'index.html'),'utf8').match(/window\.APP_VERSION="([^"]+)"/)?.[1];
 assert(/^v\d{4}\.\d{2}\.\d{2}\.(?:PAYROLL-PDF-RC\d+|CATEGORY-AI-RC16|ANNUAL-ANALYSIS-RC17|ANNUAL-COMPARE-RC18|BUDGET-ANALYSIS-RC19|HOUSEHOLD-INSIGHTS-RC20|REPORT-NAV-RC21|MONTH-CLOSE-SNAPSHOT-RC22|READ-SAFETY-PERF-RC23|PROGRESSIVE-DASHBOARD-RC24|BACKUP-HEALTH-RC25|SHELL-REUSE-RC26|BACKUP-RETRY-RC27)$/.test(version||''));
 if(stagePublic){
  // Test the exact public staging build, not just a staging-labelled source. All
  // transformation-free assets must be byte-for-byte identical to reviewed source.
  const {publicFiles}=await import(path.join(path.resolve(candidate),'ci/public-files.mjs'));
  assert.deepEqual(fs.readdirSync(stagePublic).sort(),[...publicFiles].sort());
  const stageHTML=fs.readFileSync(path.join(stagePublic,'index.html'),'utf8');
  assert.equal(stageHTML.match(/window\.APP_VERSION="([^"]+)"/)?.[1],version+'-STAGING');
  for(const file of publicFiles){
   const bytes=fs.readFileSync(path.join(stagePublic,file));
   if(!['index.html','sw.js'].includes(file))assert.deepEqual(bytes,fs.readFileSync(path.join(candidate,file)),file+' changed');
   fs.writeFileSync(path.join(temp,file),bytes);
  }
  console.log('PASS: exact staging public files matched guarded candidate allowlist and staging version');
 }
 // Test harness always replaces the actual authentication/storage interfaces and
 // runs loopback-only; neither staging nor production data is accessed.
 replace('window.APP_VERSION="synthetic-whole-app";','window.APP_VERSION='+JSON.stringify(version+'-STAGING')+';');
 replace("server.listen(0,'127.0.0.1',resolve)","server.listen(8787,'127.0.0.1',resolve)");
 replace("import http from 'node:http';","import http from 'node:http';\nimport {createHash} from 'node:crypto';");
 replace('let records,revisions,writes,rejected,reads;',`const epochKey='_write_epoch_v1',anchorKey='payroll_history_anchor_v1',home=dbPrefix.slice(0,-5),isHistory=k=>/^tokuhara-payroll-(annual|detail)-ledger-/.test(k),digest=raw=>createHash('sha256').update(raw).digest('hex');
 let records,revisions,writes,rejected,reads,anchors;`);
 replace('revisions=new Map();writes=[];rejected=[];reads=[];', 'records.set(epochKey,0);anchors={};revisions=new Map();writes=[];rejected=[];reads=[];');
 replace(`ETag:'"synthetic-root"'`,"ETag:etag('root')");
 replace(' const key=url.pathname.startsWith(dbPrefix)',` // Synthetic model of exact-next generation + append-only digest rules.
 if(url.search==='?auth=synthetic-only'&&req.headers['x-firebase-appcheck']==='synthetic-only'){
  if(url.pathname===home+anchorKey+'.json'&&req.method==='GET')return reply(200,JSON.stringify(Object.keys(anchors).length?anchors:null),{'Content-Type':'application/json'});
  const parent=url.pathname===home.slice(0,-1)+'.json',root=url.pathname===dbPrefix.slice(0,-1)+'.json';
  if((parent||root)&&['PUT','PATCH'].includes(req.method)){
   let body='';for await(const chunk of req)body+=chunk;
   try{
    assert(!(parent&&req.method!=='PATCH'));
    if(req.method==='PUT'&&req.headers['if-match']!==etag('root'))return reply(412,'conflict');
    const incoming=JSON.parse(body),delta={},added={};
    if(parent){for(const [p,v] of Object.entries(incoming)){const [head,key,...rest]=p.split('/');assert(key&&!rest.length);if(head==='data')delta[key]=v;else{assert.equal(head,anchorKey);added[key]=v;}}}
    else Object.assign(delta,incoming);
    if(delta[epochKey]!==records.get(epochKey)+1)return reply(403,'generation conflict');
    const target=req.method==='PUT'?new Map():new Map(records);
    for(const [k,v] of Object.entries(delta)){if(v===null)target.delete(k);else target.set(k,v);}
    for(const [k,v] of records)if(isHistory(k))assert.equal(target.get(k),v);
    const changes=[...new Set([...records.keys(),...target.keys()])].filter(k=>records.get(k)!==target.get(k)&&k!==epochKey);
    const expected=changes.filter(isHistory).sort();assert.deepEqual(Object.keys(added).sort(),expected);
    for(const k of expected){assert(!Object.hasOwn(anchors,k));assert.deepEqual(added[k],{generation:delta[epochKey],digest:digest(target.get(k))});}
    for(const k of changes)assert(k===monthKey||k==='tokuhara-last-update-v1'||k==='tokuhara-locked-v1'||k==='personal_'+(mode==='--year-boundary-only'?'2027-01':fixture.month)+'_tocchan'||k==='personal_'+(mode==='--year-boundary-only'?'2027-01':fixture.month)+'_sae'||isHistory(k),k+' unexpected write');
    records=target;Object.assign(anchors,added);revisions.set('root',(revisions.get('root')||0)+1);
    for(const k of changes){revisions.set(k,(revisions.get(k)||0)+1);writes.push(k);}
    return reply(200,body,{'Content-Type':'application/json',ETag:etag('root')});
   }catch(e){rejected.push(['guard',e.message]);return reply(400,'bad guarded update');}
  }
 }
 const key=url.pathname.startsWith(dbPrefix)`);
 replace("(url.pathname.startsWith(dbPrefix)||url.pathname===dbPrefix.slice(0,-1)+'.json')","(url.pathname.startsWith(home)||url.pathname===home.slice(0,-1)+'.json')");
 replace("['GET','PUT'].includes(req.method())","['GET','PUT','PATCH'].includes(req.method())");
 replace("assert(await dialog.getByRole('button',{name:'追加する（1件）',exact:true}).isEnabled());",`const save=dialog.getByRole('button',{name:'追加する（1件）',exact:true});
 assert(await save.isEnabled());
 await assertExpenseFooter(dialog,save);`);
 replace('async function expenseDraft(page,kind){',`async function assertExpenseFooter(dialog,save){
  // Wait for the finite slide-in animation, not an arbitrary frame.
  await dialog.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
  const geo=await save.evaluate(b=>{const r=b.getBoundingClientRect(),overlay=b.closest('.tk-expense-overlay');return {portal:overlay?.parentElement===document.body,visible:r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1&&r.height>=48,hit:b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};});
  assert.deepEqual(geo,{portal:true,visible:true,hit:true},'Save button must stay fully visible and tappable above navigation');
 }
 async function expenseDraft(page,kind){`);
 // Run ordinary app navigation, CSV save and month close/unclose as-is. Then
 // verify actual monthly and annual UI against the same guarded live fixture.
 replace("   assert.deepEqual(rejected,[],'unexpected synthetic HTTP operation');",`   const beforePayroll=new Map(records);
   const personal='personal_2026-12_tocchan';
   const monthly='tokuhara-payroll-detail-ledger-2026-12-tocchan-r000001-v1',annual='tokuhara-payroll-annual-ledger-2026-tocchan-r000001-v1';
   await navigate(page,'個人費');await page.getByRole('button',{name:/使う月の収入を(修正|入力)/}).click();
   const income=page.getByRole('region',{name:'収入入力',exact:true});await income.waitFor();await income.getByText('最新版の給与・賞与履歴を確認しています…').waitFor({state:'hidden'});
   if(${manualOnly}){
    assert.equal(await income.getByText('明細を見ながら金額を入力してください。',{exact:false}).count(),1);
    assert.equal(await income.locator('input[type=file]').count(),0,'No payroll PDF file input in manual mode');
    assert.equal(await income.getByRole('button',{name:/PDFから読み取る/}).count(),0);
   }
   const salary=income.getByRole('region',{name:'給与の入力',exact:true});
   await salary.getByRole('button',{name:'税金・控除の内訳（任意）'}).click();
   await salary.getByLabel('給与・所得税',{exact:true}).fill('5000');await salary.getByRole('checkbox').check();
   await income.getByRole('button',{name:'保存',exact:true}).click();await income.waitFor({state:'hidden'});
   assert.equal(JSON.parse(records.get(personal)).payrollDetailsV1.salary.incomeTax,5000);
   assert.deepEqual(JSON.parse(records.get(personal)).expenses,JSON.parse(beforePayroll.get(personal)).expenses);
   assert.equal(anchors[monthly].digest,digest(records.get(monthly)));
   await navigate(page,'管理');await click(page,'📊 年収・税金');const panel=page.getByRole('region',{name:'年収・税金',exact:true});
   await panel.getByRole('button',{name:'とっくん',exact:true}).click();await panel.getByText(/記録時の基本額と一致する内訳 1件/).waitFor();
   await panel.getByRole('button',{name:'源泉徴収票を登録',exact:true}).click();const editor=panel.getByRole('region',{name:'源泉徴収票の入力',exact:true});
   if(${manualOnly}){
    assert.equal(await editor.getByText('源泉徴収票を見ながら金額を入力してください。',{exact:false}).count(),1);
    assert.equal(await editor.locator('input[type=file]').count(),0);
    assert.equal(await editor.getByRole('button',{name:/PDFから読み取る/}).count(),0);
   }
   await editor.getByLabel('票の識別名（正式社名不要）',{exact:true}).fill('合成勤務先');
   await editor.getByLabel('支払金額',{exact:true}).fill('7000000');
   await editor.locator('label').filter({hasText:'他の票との関係'}).locator('select').selectOption('independent');
   await editor.getByRole('checkbox').check();await editor.getByRole('button',{name:'保存',exact:true}).click();await editor.waitFor({state:'hidden'});
   assert.equal(JSON.parse(records.get(annual)).record.slips[0].payment,7000000);assert.equal(anchors[annual].digest,digest(records.get(annual)));
   assert(anchors[annual].generation>anchors[monthly].generation);
   for(const [k,v] of beforePayroll)if(![personal,epochKey,'tokuhara-last-update-v1'].includes(k))assert.equal(records.get(k),v,k+' unchanged');
   await page.reload();await monthSelect(page).waitFor({state:'visible'});await navigate(page,'管理');await click(page,'📊 年収・税金');await panel.getByRole('button',{name:'とっくん',exact:true}).click();
   await panel.getByRole('button',{name:'編集：合成勤務先',exact:true}).waitFor();
   await panel.getByText(/記録時の基本額と一致する内訳 1件/).waitFor();
   console.log('PASS: actual guarded UI joint save, month close/reopen, monthly payroll, annual slip, immutable digests, reload and other data unchanged '+width);
   // Both personal expense forms must be usable in the actual app, not an
   // isolated mock layout. Short portrait viewport, full app nav, both themes.
   await navigate(page,'個人費');
   if(width===412)await page.setViewportSize({width:360,height:520});
   await page.emulateMedia({reducedMotion:'no-preference'});
   for(const [person,label] of [['tocchan','とっくん'],['sae','さえさん']]){
    await page.getByRole('button',{name:'👤 '+label,exact:true}).click();
    const key='personal_2026-12_'+person,before=new Map(records),record=JSON.parse(before.get(key)),name='保存確認'+label;
    await page.clock.setFixedTime(new Date(person==='tocchan'?'2026-12-19T03:00:03Z':'2026-12-19T03:00:04Z'));
    await click(page,'＋ 支出を追加');
    const dialog=page.getByRole('dialog',{name:'個人費',exact:true});
    await dialog.waitFor();
    await dialog.getByLabel('店名・用途',{exact:true}).fill(name);
    await dialog.getByLabel('品目1 金額',{exact:true}).fill('123');
    const save=dialog.getByRole('button',{name:'追加する（1件）',exact:true});
    await assertExpenseFooter(dialog,save);
    await save.click();await dialog.waitFor({state:'hidden'});
    let next=JSON.parse(records.get(key));
    assert.equal(next.expenses.length,record.expenses.length+1);
    assert.equal(next.expenses.find(x=>x.name===name).total,123);
    const row=page.getByRole('button',{name:name+'の操作',exact:true});await row.click();await click(page,'編集');
    await dialog.waitFor();
    await dialog.getByLabel('品目1 金額',{exact:true}).fill('234');
    const update=dialog.getByRole('button',{name:'更新する',exact:true});
    await assertExpenseFooter(dialog,update);await update.click();await dialog.waitFor({state:'hidden'});
    next=JSON.parse(records.get(key));assert.equal(next.expenses.find(x=>x.name===name).total,234);
    const {expenses:oldExpenses,...oldRest}=record,{expenses:newExpenses,...newRest}=next;
    if(!Object.hasOwn(oldRest,'_recurringSnapshot')){assert.deepEqual(newRest._recurringSnapshot,person==='sae'?[]:fixture.master.personalRecurring.tocchan);delete newRest._recurringSnapshot;}
    assert.deepEqual(newRest,oldRest,'income and payroll are unchanged by expense saves');
    for(const [k,v] of before)if(![key,epochKey,'tokuhara-last-update-v1'].includes(k))assert.equal(records.get(k),v,k+' unchanged');
    await page.getByRole('button',{name:'テーマ切替',exact:true}).first().click();
   }
   await page.reload();await monthSelect(page).waitFor({state:'visible'});await navigate(page,'個人費');
   for(const label of ['とっくん','さえさん']){
    await page.getByRole('button',{name:'👤 '+label,exact:true}).click();await visible(page,'保存確認'+label,true);
   }
   console.log('PASS: actual personal add/edit, visible tappable footer, both spouses, themes, reload '+width);

   assert.deepEqual(rejected,[],'unexpected synthetic HTTP operation');`);
 fs.writeFileSync(path.join(temp,'ci/guarded-test.mjs'),script);
 execFileSync(process.execPath,[path.join(temp,'ci/guarded-test.mjs'),temp,driver,chrome],{stdio:'inherit'});
 if(version.endsWith('HOUSEHOLD-INSIGHTS-RC20')||version.endsWith('REPORT-NAV-RC21')||version.endsWith('MONTH-CLOSE-SNAPSHOT-RC22')||version.endsWith('READ-SAFETY-PERF-RC23')||version.endsWith('PROGRESSIVE-DASHBOARD-RC24')||version.endsWith('BACKUP-HEALTH-RC25')||version.endsWith('SHELL-REUSE-RC26')||version.endsWith('BACKUP-RETRY-RC27'))execFileSync(process.execPath,[path.join(temp,'ci/guarded-test.mjs'),temp,driver,chrome,'--insights-only'],{stdio:'inherit'});
 execFileSync(process.execPath,[path.join(temp,'ci/guarded-test.mjs'),temp,driver,chrome,'--year-boundary-only'],{stdio:'inherit'});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
