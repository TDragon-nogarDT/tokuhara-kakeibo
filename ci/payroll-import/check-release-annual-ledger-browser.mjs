// Exercise the actual bundled staging gate, UI and save adapter. No PDF read
// in this test (separate sandbox and whole-app PDF tests). Synthetic only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const [candidate,stage,driver,chrome]=process.argv.slice(2);
assert(candidate&&stage&&driver&&chrome);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'annual-release-'));
try{
 fs.mkdirSync(path.join(temp,'ci'));fs.cpSync(stage,temp,{recursive:true});
 for(const file of ['synthetic-acceptance.mjs','public-files.mjs'])fs.copyFileSync(path.join(candidate,'ci',file),path.join(temp,'ci',file));
 let script=fs.readFileSync(path.join(candidate,'ci/check-app-flow-browser.mjs'),'utf8');
 const replace=(a,b)=>{assert.equal(script.split(a).length,2,'Review staging annual test anchor: '+a.slice(0,100));script=script.replace(a,()=>b);};
 const version=fs.readFileSync(path.join(stage,'index.html'),'utf8').match(/window\.APP_VERSION="([^"]+)"/)?.[1];
 assert(/^v\d{4}\.\d{2}\.\d{2}\.(?:PAYROLL-PDF-RC\d+|CATEGORY-AI-RC16|ANNUAL-ANALYSIS-RC17|ANNUAL-COMPARE-RC18|BUDGET-ANALYSIS-RC19|HOUSEHOLD-INSIGHTS-RC20|REPORT-NAV-RC21|MONTH-CLOSE-SNAPSHOT-RC22|READ-SAFETY-PERF-RC23|PROGRESSIVE-DASHBOARD-RC24|BACKUP-HEALTH-RC25|SHELL-REUSE-RC26|BACKUP-RETRY-RC27)-STAGING$/.test(version||''),'Review staging version');
 replace('window.APP_VERSION="synthetic-whole-app";','window.APP_VERSION='+JSON.stringify(version)+';');
 replace("server.listen(0,'127.0.0.1',resolve)","server.listen(8787,'127.0.0.1',resolve)");
 replace("![monthKey,'tokuhara-last-update-v1','tokuhara-locked-v1'].includes(key)", "!key.startsWith('tokuhara-payroll-annual-ledger-2026-tocchan-r')");
 replace('for(const width of [412,1366])','for(const width of [412,1366])');
 const anchor="await monthSelect(page).waitFor({state:'visible'});assert.equal(await monthSelect(page).inputValue(),fixture.month);";
 replace(anchor,`${anchor}
   const original=new Map(records),prefix='tokuhara-payroll-annual-ledger-2026-tocchan-r';
   const annualKey=n=>prefix+String(n).padStart(6,'0')+'-v1';
   await navigate(page,'管理');await click(page,'📊 年収・税金');
   const panel=page.getByRole('region',{name:'年収・税金',exact:true});
   await panel.getByRole('button',{name:'とっくん',exact:true}).click();
   await panel.getByRole('button',{name:'源泉徴収票を登録',exact:true}).click();
   const editor=panel.getByRole('region',{name:'源泉徴収票の入力',exact:true});
   await editor.getByLabel('票の識別名（正式社名不要）',{exact:true}).fill('合成勤務先');
   await editor.getByLabel('支払金額',{exact:true}).fill('7000000');
   await editor.locator('label').filter({hasText:'他の票との関係'}).locator('select').selectOption('independent');
   await editor.getByRole('checkbox').check();
   await editor.getByRole('button',{name:'保存',exact:true}).click();
   await editor.waitFor({state:'hidden'});
   assert.deepEqual(writes,[annualKey(1)]);
   const firstRaw=records.get(annualKey(1)),first=JSON.parse(firstRaw);
   assert.equal(first.record.slips[0].payment,7000000);assert.equal(first.previous,null);
   await panel.getByLabel('この年の全給与が登録済みの票に含まれ、重複関係を確認しました。').check();
   await panel.getByRole('button',{name:'対象範囲を確認済みにする'}).click();
   await panel.getByText('対象範囲確認済み',{exact:true}).waitFor();
   assert.deepEqual(writes,[annualKey(1),annualKey(2)]);assert.equal(records.get(annualKey(1)),firstRaw);
   assert.equal(JSON.parse(records.get(annualKey(2))).record.coverage,'all');
   for(const [k,v] of original)assert.equal(records.get(k),v,k+' unchanged');
   await page.reload();await monthSelect(page).waitFor({state:'visible'});
   await navigate(page,'管理');await click(page,'📊 年収・税金');
   await panel.getByRole('button',{name:'とっくん',exact:true}).click();
   await panel.getByText('対象範囲確認済み',{exact:true}).waitFor();
   // Changing the version to non-staging at runtime must fail closed.
   await page.evaluate(()=>window.APP_VERSION='not-staging');
   await panel.getByRole('button',{name:'編集：合成勤務先',exact:true}).click();
   await editor.getByLabel('支払金額',{exact:true}).fill('7000001');
   await editor.getByRole('checkbox').check();
   await editor.getByRole('button',{name:'保存',exact:true}).click();
   await panel.getByText('保存結果を確認できませんでした。再送せず「更新」で登録内容を確認してください。',{exact:true}).waitFor();
   assert.deepEqual(writes,[annualKey(1),annualKey(2)]);
   assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
   console.log('PASS: actual bundled staging annual UI, append-only CAS, reload, unchanged unrelated records, non-staging denial '+width);
   continue;
 `);
 fs.writeFileSync(path.join(temp,'ci/test.mjs'),script);
 execFileSync(process.execPath,[path.join(temp,'ci/test.mjs'),temp,driver,chrome],{stdio:'inherit'});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
