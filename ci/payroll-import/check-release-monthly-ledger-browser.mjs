// Exercise the actual bundled staging gate, UI and save adapter. No PDF read
// in this test (separate sandbox and whole-app PDF tests). Synthetic only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const [candidate,stage,driver,chrome]=process.argv.slice(2);
assert(candidate&&stage&&driver&&chrome);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'monthly-release-'));
try{
 fs.mkdirSync(path.join(temp,'ci'));fs.cpSync(stage,temp,{recursive:true});
 for(const file of ['synthetic-acceptance.mjs','public-files.mjs'])fs.copyFileSync(path.join(candidate,'ci',file),path.join(temp,'ci',file));
 let script=fs.readFileSync(path.join(candidate,'ci/check-app-flow-browser.mjs'),'utf8');
 const replace=(a,b)=>{assert.equal(script.split(a).length,2,'Review staging monthly test anchor: '+a.slice(0,100));script=script.replace(a,()=>b);};
 const version=fs.readFileSync(path.join(stage,'index.html'),'utf8').match(/window\.APP_VERSION="([^"]+)"/)?.[1];
 assert(/^v\d{4}\.\d{2}\.\d{2}\.(?:PAYROLL-PDF-RC\d+|CATEGORY-AI-RC16|ANNUAL-ANALYSIS-RC17|ANNUAL-COMPARE-RC18|BUDGET-ANALYSIS-RC19|HOUSEHOLD-INSIGHTS-RC20|REPORT-NAV-RC21|MONTH-CLOSE-SNAPSHOT-RC22|READ-SAFETY-PERF-RC23|PROGRESSIVE-DASHBOARD-RC24|BACKUP-HEALTH-RC25|SHELL-REUSE-RC26|BACKUP-RETRY-RC27)-STAGING$/.test(version||''),'Review staging version');
 replace('window.APP_VERSION="synthetic-whole-app";','window.APP_VERSION='+JSON.stringify(version)+';');
 replace("server.listen(0,'127.0.0.1',resolve)","server.listen(8787,'127.0.0.1',resolve)");
 replace(`ETag:'"synthetic-root"'`, "ETag:etag('root')");
 replace(" const key=url.pathname.startsWith(dbPrefix)",` if(url.pathname===dbPrefix.slice(0,-1)+'.json'&&req.method==='PUT'&&url.search==='?auth=synthetic-only'&&req.headers['x-firebase-appcheck']==='synthetic-only'){
  if(req.headers['if-match']!==etag('root'))return reply(412,'conflict');
  let body='';for await(const chunk of req)body+=chunk;
  const target=JSON.parse(body),personal='personal_2026-12_tocchan',prefix='tokuhara-payroll-detail-ledger-2026-12-tocchan-r';
  const changes=Object.keys(target).filter(k=>target[k]!==records.get(k));
  assert(changes.includes(personal));assert(changes.every(k=>k===personal||k.startsWith(prefix)));
  for(const k of records.keys())assert(Object.hasOwn(target,k));
  records=new Map(Object.entries(target));revisions.set('root',(revisions.get('root')||0)+1);revisions.set(personal,(revisions.get(personal)||0)+1);writes.push('root');
  return reply(200,body,{'Content-Type':'application/json',ETag:etag('root')});
 }
 const key=url.pathname.startsWith(dbPrefix)`);
  const anchor="await monthSelect(page).waitFor({state:'visible'});assert.equal(await monthSelect(page).inputValue(),fixture.month);";
 replace(anchor,`${anchor}
   const personal='personal_2026-12_tocchan',original=new Map(records),prefix='tokuhara-payroll-detail-ledger-2026-12-tocchan-r';
   const ledgerKey=n=>prefix+String(n).padStart(6,'0')+'-v1';
   const editor=page.getByRole('region',{name:'収入入力',exact:true});
   const open=async()=>{await navigate(page,'個人費');await page.getByRole('button',{name:/使う月の収入を(修正|入力)/}).click();await editor.waitFor();await editor.getByText('最新版の給与・賞与履歴を確認しています…').waitFor({state:'hidden'});};
   await open();
   const salary=editor.getByRole('region',{name:'給与の入力',exact:true});
   await salary.getByRole('button',{name:'税金・控除の内訳（任意）'}).click();
   await salary.getByLabel('給与・所得税',{exact:true}).fill('5000');
   assert(await editor.getByRole('button',{name:'保存',exact:true}).isDisabled());
   await salary.getByRole('checkbox').check();
   await editor.getByRole('button',{name:'保存',exact:true}).click();await editor.waitFor({state:'hidden'});
   assert.equal(writes.filter(k=>k==='root').length,1);
   const saved=JSON.parse(records.get(personal)),first=records.get(ledgerKey(1));
   assert.equal(saved.payrollDetailsV1.salary.incomeTax,5000);assert.equal(saved.payrollDetailRevisionV1.revision,1);
   assert.deepEqual(saved.expenses,fixture.personalA.expenses);assert.deepEqual(saved._recurringSnapshot,fixture.master.personalRecurring.tocchan);
   for(const [k,v] of original)if(k!==personal)assert.equal(records.get(k),v,k+' unchanged');
   await page.reload();await monthSelect(page).waitFor({state:'visible'});
   await navigate(page,'管理');await click(page,'📊 年収・税金');
   const panel=page.getByRole('region',{name:'年収・税金',exact:true});
   await panel.getByRole('button',{name:'とっくん',exact:true}).click();
   await panel.getByText(/記録時の基本額と一致する内訳 1件/).waitFor();
   // Simulate an old backup or old app writing the previous personal leaf.
   records.set(personal,original.get(personal));revisions.set('root',2);
   await page.reload();await monthSelect(page).waitFor({state:'visible'});
   await navigate(page,'管理');await click(page,'📊 年収・税金');
   await panel.getByRole('button',{name:'とっくん',exact:true}).click();
   await panel.getByText(/再確認・形式不正で除外 1件/).waitFor();
   await open();await editor.getByText('旧版の控除内訳があります',{exact:true}).waitFor();
   assert(await editor.getByRole('button',{name:'保存',exact:true}).isDisabled());
   page.once('dialog',d=>d.accept());await editor.getByRole('button',{name:'古い内訳を取り消して保存',exact:true}).click();await editor.waitFor({state:'hidden'});
   assert.equal(writes.filter(k=>k==='root').length,2);assert.equal(records.get(ledgerKey(1)),first);
   assert.equal(JSON.parse(records.get(personal)).payrollDetailsV1.salary,null);
   assert.equal(JSON.parse(records.get(ledgerKey(2))).revision,2);
   await open();assert.equal(await editor.getByText('旧版の控除内訳があります',{exact:true}).count(),0);
   await editor.getByRole('button',{name:'取消',exact:true}).click();
   await page.evaluate(()=>window.APP_VERSION='not-staging');await open();
   assert.equal(await editor.getByRole('button',{name:'税金・控除の内訳（任意）'}).count(),0);
   assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
   console.log('PASS: actual bundled staging monthly UI, root CAS, reload, stale annual exclusion, explicit tombstone, unchanged unrelated records and production gate '+width);
   continue;
 `);
 fs.writeFileSync(path.join(temp,'ci/test.mjs'),script);
 execFileSync(process.execPath,[path.join(temp,'ci/test.mjs'),temp,driver,chrome],{stdio:'inherit'});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
