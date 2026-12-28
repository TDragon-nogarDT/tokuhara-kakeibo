// Adapt legacy regression harnesses to the candidate's updated component and
// restore boundaries. Preserve the legacy assertions; exercise new guards too.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
export function adaptReleaseTests(root){
 const edit=(name,changes)=>{
  const file=path.join(root,'ci',name+'.mjs');let s=fs.readFileSync(file,'utf8');
  for(const [a,b,all=false] of changes){
   assert(s.includes(a)&& (all||s.split(a).length===2),'Review test anchor '+name+': '+a);
   s=all?s.replaceAll(a,()=>b):s.replace(a,()=>b);
  }
  fs.writeFileSync(file,s);
 };
 edit('check-personal-recurring',[
  [String.raw`assert.equal([...html.matchAll(/\b__tkRecurringForMonth\(/g)].length,5);`,String.raw`assert.equal([...html.matchAll(/\b__tkRecurringForMonth\(/g)].length,7);`],
  ["const marker='const finalRe=","const marker='let finalRe="],
  ["// Hidden master rows",`// Test the candidate's exact root-save recurring snapshot function too.
const rootMarker='recurringSnapshot:(data,month,person,next)=>';
const rootStart=html.indexOf(rootMarker),rootEnd=html.indexOf(',beforePut',rootStart);
assert(rootStart>=0&&rootEnd>rootStart&&html.indexOf(rootMarker,rootStart+1)===-1);
const rootSnapshotExpr=html.slice(rootStart+'recurringSnapshot:'.length,rootEnd);
const rootData={'tokuhara-master-v2':JSON.stringify(master)};
function rootSnapshot(month,next,person='tocchan'){
 const ctx=vm.createContext({recurringForMonth:select,eN:()=>current,rootData,month,next,person});
 return JSON.parse(JSON.stringify(vm.runInContext('const __tkRecurringForMonth='+wrapper+';('+rootSnapshotExpr+')(rootData,month,person,next)',ctx)));
}
current='2026-12';
for(const month of ['2026-11','2026-12','2027-01'])for(const next of [{},{_recurringSnapshot:snap},{_recurringSnapshot:[]}])assert.deepEqual(rootSnapshot(month,next),snapshot(month,next));
assert.deepEqual(rootSnapshot('2027-02',{},'sae'),select(master,'sae','2027-02',null,current));
current='2027-01';
assert.deepEqual(rootSnapshot('2026-12',{_recurringSnapshot:snap}),snap);
// Hidden master rows`]
 ]);
 edit('check-finance',[["html.indexOf('function kde(',lifeStart)","html.indexOf('const TkAnnualTaxStore=',lifeStart)"]]);
 edit('check-month-close',[
  ["import {recurringForMonth}","import {mayLeavePayrollDraft} from '../payroll-feature.mjs';\nimport {recurringForMonth}"],
  ["const deps={Yh:key","const deps={mayLeavePayrollDraft,Yh:key"],
  ["t=setup();t.cancel();","t=setup();t.ctx.mayLeavePayrollDraft=()=>false;await t.toggle();assert.equal(t.writes.length,0);assert.equal(t.messages.length,0);\nt=setup();t.cancel();"]
 ]);
 edit('check-rest-auth',[
  ["function context({appCheck",`const {annualRestoreReview}=await import(pathToFileURL(path.resolve(path.dirname(file),'payroll-feature.mjs')).href);
const restoreToken=(await annualRestoreReview(existing,Object.fromEntries(Object.entries(validBackup).filter(([k])=>k!=='schemaVersion')),'A')).token;
const noopToken=(await annualRestoreReview(existing,existing,'A')).token;
function context({appCheck`],
  ["  createAuthSession,exportBackupSnapshot","  restoreToken,noopToken,createAuthSession,exportBackupSnapshot"],
  ["tkRestoreBackupAtomically(backup)","tkRestoreBackupAtomically(backup,restoreToken)",true],
  ["JSON.stringify({schemaVersion:1,...existing})+')'","JSON.stringify({schemaVersion:1,...existing})+',noopToken)'"],
  ["const r=context({...ok,kind:'restore'});","const unreviewed=context({...ok,kind:'restore'});await assert.rejects(()=>unreviewed.run('tkRestoreBackupAtomically(backup)'),/復元テスト/);assert.equal(unreviewed.requests.length,0);\nconst r=context({...ok,kind:'restore'});"]
 ]);
 edit('check-backup',[["'async function tkRestoreBackupAtomically(backup)'","'async function tkRestoreBackupAtomically(backup,annualToken)'"]]);
 edit('check-sw',[
  ["import vm from 'node:vm';","import vm from 'node:vm';\nimport path from 'node:path';\nimport {webcrypto} from 'node:crypto';"],
  ["const setup=({offline","const sandboxPath=paths.find(p=>p.includes('payroll-sandbox-'));assert(sandboxPath);\nconst sandboxUrl=resolve(sandboxPath),sandboxBytes=fs.readFileSync(path.join(path.dirname(process.argv[2]||'sw.js'),path.basename(new URL(sandboxUrl).pathname)));\nconst setup=({offline"],
  ["new Response('cached:'+r.url)","new Response(r.url===sandboxUrl?sandboxBytes:'cached:'+r.url)"],
  ["{URL,Request,Response,Set,Map,Promise,","{URL,Request,Response,Set,Map,Promise,crypto:webcrypto,btoa,Uint8Array,"],
  ["assert.equal(await (await p).text(),'cached:'+resolve(url));","if(resolve(url)===sandboxUrl)assert.deepEqual(Buffer.from(await (await p).arrayBuffer()),sandboxBytes);else assert.equal(await (await p).text(),'cached:'+resolve(url));"],
  ["assert.equal(normal.requests.length,0,'Warm shell must not re-fetch static bytes');","assert.equal(normal.requests.length,0,'Warm shell must not re-fetch static bytes');\nnormal.entries.set(sandboxUrl,new Response('tampered'));assert.equal((await normal.fetchEvent(sandboxPath)).status,503);assert.equal(normal.requests.length,0,'Tampered sandbox must not be served or silently re-fetched');"]
 ]);
 edit('check-expense-layout-browser',[["item,kind,u:{jsx:node,jsxs:node}","item,kind,QM:{createPortal:tree=>tree},document:{body:{}},u:{jsx:node,jsxs:node}"],["extract('function cN(','function Mde(')","extract('function cN(','const TkMonthlyIncomeEditor=')"]]);
 edit('check-integrated-ui-browser',[["'/backup-integrity.mjs']","'/backup-integrity.mjs','/payroll-feature.mjs']"],["extract('function TkLifePlan(','function kde(')","extract('function TkLifePlan(','const TkAnnualTaxStore=')"]]);
 edit('check-app-flow-browser',[
  ["const key=url.pathname.startsWith(dbPrefix)",`if(url.pathname===dbPrefix.slice(0,-1)+'.json'&&req.method==='GET'&&url.search==='?auth=synthetic-only'&&req.headers['x-firebase-appcheck']==='synthetic-only'){reads.push('root');return reply(200,JSON.stringify(Object.fromEntries(records)),{'Content-Type':'application/json',ETag:'"synthetic-root"'});}
 const key=url.pathname.startsWith(dbPrefix)`],
  ["url.pathname.startsWith(dbPrefix)&&url.search===","(url.pathname.startsWith(dbPrefix)||url.pathname===dbPrefix.slice(0,-1)+'.json')&&url.search==="],
  ["await click(page,'📊 年収');await visible(page,'2026年 家族全体の収支');await click(page,'この年の年収を集計する');await visible(page,'給与・賞与の控除差額分析');","await click(page,'📊 年収・税金');await visible(page,'2026年分');await visible(page,'年間サマリー');await page.locator('summary').filter({hasText:'従来の年収・月別明細集計'}).click();await click(page,'この年の年収を集計する');await visible(page,'給与・賞与の控除差額分析');"]]);
 const suite=path.join(root,'ci/check-release-suite.mjs');
 let s=fs.readFileSync(suite,'utf8');
 if(s.includes("run('ci/payroll-import/check-annual-backup.mjs',[root]);"))fs.writeFileSync(suite,s.replace("run('ci/payroll-import/check-annual-backup.mjs',[root]);","run('ci/payroll-import/check-annual-backup.mjs',[root,'--integrated']);"));
}
