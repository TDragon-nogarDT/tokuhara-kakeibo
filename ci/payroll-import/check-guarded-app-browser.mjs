// Actual integrated guarded bundle, isolated browser, synthetic loopback server.
// Complements (does not replace) actual Firebase Rules/REST emulator tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const [candidate,driver,chrome]=process.argv.slice(2);
assert(candidate&&driver&&chrome);
assert(fs.existsSync(path.join(candidate,'GUARDED-DEVELOPMENT-ONLY.txt')),'Guarded development build required');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'guarded-release-'));
try{
 fs.cpSync(candidate,temp,{recursive:true});
 let script=fs.readFileSync(path.join(temp,'ci/check-app-flow-browser.mjs'),'utf8');
 const replace=(a,b)=>{assert.equal(script.split(a).length,2,'Review guarded browser anchor: '+a.slice(0,100));script=script.replace(a,()=>b);};
 const version=fs.readFileSync(path.join(candidate,'index.html'),'utf8').match(/window\.APP_VERSION="([^"]+)"/)?.[1];
 assert(/^v\d{4}\.\d{2}\.\d{2}\.PAYROLL-PDF-RC\d+$/.test(version||''));
 // Only the harness gets a synthetic staging version; no deployable staging build.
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
    for(const k of changes)assert(k===monthKey||k==='tokuhara-last-update-v1'||k==='tokuhara-locked-v1'||k==='personal_2026-12_tocchan'||isHistory(k),k+' unexpected write');
    records=target;Object.assign(anchors,added);revisions.set('root',(revisions.get('root')||0)+1);
    for(const k of changes){revisions.set(k,(revisions.get(k)||0)+1);writes.push(k);}
    return reply(200,body,{'Content-Type':'application/json',ETag:etag('root')});
   }catch(e){rejected.push(['guard',e.message]);return reply(400,'bad guarded update');}
  }
 }
 const key=url.pathname.startsWith(dbPrefix)`);
 replace("(url.pathname.startsWith(dbPrefix)||url.pathname===dbPrefix.slice(0,-1)+'.json')","(url.pathname.startsWith(home)||url.pathname===home.slice(0,-1)+'.json')");
 replace("['GET','PUT'].includes(req.method())","['GET','PUT','PATCH'].includes(req.method())");
 replace("if(key!=='tokuhara-locked-v1')assert.equal(records.get(key),value,key+' unchanged');","if(key!=='tokuhara-locked-v1'&&key!==epochKey)assert.equal(records.get(key),value,key+' unchanged');");
 // Run ordinary app navigation, CSV save and month close/unclose as-is. Then
 // verify actual monthly and annual UI against the same guarded live fixture.
 replace("   assert.deepEqual(rejected,[],'unexpected synthetic HTTP operation');",`   const beforePayroll=new Map(records);
   const personal='personal_2026-12_tocchan';
   const monthly='tokuhara-payroll-detail-ledger-2026-12-tocchan-r000001-v1',annual='tokuhara-payroll-annual-ledger-2026-tocchan-r000001-v1';
   await navigate(page,'個人費');await page.getByRole('button',{name:/使う月の収入を(修正|入力)/}).click();
   const income=page.getByRole('region',{name:'収入入力',exact:true});await income.waitFor();await income.getByText('最新版の給与・賞与履歴を確認しています…').waitFor({state:'hidden'});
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
   assert.deepEqual(rejected,[],'unexpected synthetic HTTP operation');`);
 fs.writeFileSync(path.join(temp,'ci/guarded-test.mjs'),script);
 execFileSync(process.execPath,[path.join(temp,'ci/guarded-test.mjs'),temp,driver,chrome],{stdio:'inherit'});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
