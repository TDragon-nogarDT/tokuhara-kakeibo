// Reproducible LOCAL staging-candidate assembly. Never deploys or writes source.
// PDF parser and bundler assets are hash-verified by build-isolated.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {adaptReleaseTests} from './adapt-release-tests.mjs';
import {adaptGuardedReleaseTests} from './adapt-guarded-release-tests.mjs';
import {integrateMonthly} from './integrate-monthly.mjs';
import {integrateAnnual} from './integrate-annual.mjs';
import {integrateBackupHtml,integrateBackupIntegrity,integrateBackupTransport} from './integrate-annual-backup.mjs';
import {integrateEpochLeaves} from './integrate-epoch-leaves.mjs';
import {integrateEpochRoots,integrateEpochNativeBackup} from './integrate-epoch-roots.mjs';
const [basePath,outPath,tar,bundler,version,mode,...extra]=process.argv.slice(2);
assert(!extra.length&&(mode===undefined||mode==='--guarded-development'||mode==='--guarded-production-preview'),'Unrecognized build mode');
const productionPreview=mode==='--guarded-production-preview';
const guarded=mode==='--guarded-development'||productionPreview;
assert(basePath&&outPath&&tar&&bundler&&/^v\d{4}\.\d{2}\.\d{2}\.PAYROLL-PDF-RC\d+$/.test(version||''),'Specify BASE OUT PDF_TGZ ESBUILD_TGZ VERSION');
const base=path.resolve(basePath),out=path.resolve(outPath),here=path.dirname(fileURLToPath(import.meta.url));
assert(!fs.existsSync(out),'Output exists; no overwrite');
const work=fs.mkdtempSync(path.join(path.dirname(out),'.payroll-candidate-'));
const read=n=>fs.readFileSync(path.join(work,n),'utf8');
const write=(n,s)=>fs.writeFileSync(path.join(work,n),s);
const once=(s,a,b)=>{assert.equal(s.split(a).length,2,'Review anchor '+a.slice(0,100));return s.replace(a,()=>b);};
const run=(p,args)=>execFileSync(p,args,{stdio:'inherit'});
try{
 fs.cpSync(base,work,{recursive:true,filter:s=>!['.git','regression.log'].includes(path.basename(s))});
 fs.cpSync(here,path.join(work,'ci/payroll-import'),{recursive:true});
 const assetDir=fs.mkdtempSync(path.join(work,'build-payroll-'));
 run(process.execPath,[path.join(here,'build-isolated.mjs'),path.resolve(tar),path.resolve(bundler),path.join(assetDir,'sandbox.html')]);
 const sandbox=fs.readFileSync(path.join(assetDir,'sandbox.html'));
 const digest=createHash('sha256').update(sandbox).digest('hex');
 const integrity='sha256-'+createHash('sha256').update(sandbox).digest('base64');
 const sandboxName='payroll-sandbox-'+digest+'.html';
 const sandboxScript=String(sandbox).match(/<script>([\s\S]*?)<\/script>/)?.[1];assert(sandboxScript);
 const sandboxScriptHash='sha256-'+createHash('sha256').update(sandboxScript).digest('base64');
 fs.writeFileSync(path.join(work,sandboxName),sandbox);
 // Strict release-only reader; no PDF bytes read until the expected controlling
 // worker has authenticated the release and the selected static asset passes SRI.
 for(const n of fs.readdirSync(here).filter(n=>n.endsWith('.mjs')))fs.copyFileSync(path.join(here,n),path.join(assetDir,n));
 let c=fs.readFileSync(path.join(assetDir,'isolated-client.mjs'),'utf8');
 c=once(c,"const url=new URL('./payroll-sandbox.html',doc.URL);",`const url=new URL('./${sandboxName}',doc.URL);
 const sw=doc.defaultView?.navigator?.serviceWorker;
 const version=doc.defaultView?.APP_VERSION;
 const expected=${JSON.stringify(integrity)};
 const admitted=async(controller)=>{
  if(!controller||!version||sw.controller!==controller)return false;
  const response=await new Promise(resolve=>{
   const ch=new MessageChannel();
   const timer=setTimeout(()=>{ch.port1.close();resolve(null)},2000);
   ch.port1.onmessage=({data})=>{clearTimeout(timer);ch.port1.close();resolve(data)};
   try{controller.postMessage({type:'TK_PAYROLL_SHELL',path:url.pathname,integrity:expected,version},[ch.port2])}catch{clearTimeout(timer);ch.port1.close();resolve(null)}
  });
  if(response?.ok!==true||response.version!==version||sw.controller!==controller)return false;
  const res=await fetch(url.href,{integrity:expected,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  if(!res.ok||sw.controller!==controller)return false;
  const bytes=await res.arrayBuffer();if(sw.controller!==controller)return false;
  return bytes;
 };`);
 c=once(c,"   try{\n    frame=doc.createElement('iframe');",`   const controller=sw?.controller;
   (async()=>{try{
    const verified=await admitted(controller);if(!verified||done){job.finish(manual('sandbox-unavailable'));return;}
    assetURL=URL.createObjectURL(new Blob([verified],{type:'text/html;charset=utf-8'}));
    frame=doc.createElement('iframe');`);
 c=once(c,'let frame,port,transferPort,timer,done=false;','let frame,port,transferPort,timer,assetURL,done=false;');
 c=once(c,'frame?.remove();if(current===job)','frame?.remove();if(assetURL)URL.revokeObjectURL(assetURL);if(current===job)');
 c=once(c,'frame.src=url.href;','frame.src=assetURL;');
 c=once(c,'const bytes=await file.arrayBuffer();if(done)return;','if(sw.controller!==controller){job.finish(manual(\'sandbox-unavailable\'));return;}\n         const bytes=await file.arrayBuffer();if(done)return;\n         if(sw.controller!==controller){job.finish(manual(\'sandbox-unavailable\'));return;}');
 c=once(c,"   }catch{job.finish(manual('sandbox-unavailable'));}\n  });","   }catch{job.finish(manual('sandbox-unavailable'));}})();\n  });");
 fs.writeFileSync(path.join(assetDir,'isolated-client.mjs'),c);
 let backupTransport=integrateBackupTransport(read('backup-transport.mjs'));
 if(guarded){
  const rootModules=integrateEpochRoots(fs.readFileSync(path.join(assetDir,'monthly-detail-transport.mjs'),'utf8'),backupTransport);
  fs.writeFileSync(path.join(assetDir,'monthly-detail-transport.mjs'),rootModules.monthly);
  backupTransport=rootModules.backup.replace('from "./write-epoch-prototype.mjs"','from "./payroll-import/write-epoch-prototype.mjs"').replace('from "./history-anchors.mjs"','from "./payroll-import/history-anchors.mjs"');
  const leaves=integrateEpochLeaves(read('cloud-read.mjs'),read('cloud-save.mjs'),read('month-cas.mjs'),{modulePath:'./payroll-feature.mjs'});
  for(const [name,source] of Object.entries({'cloud-read.mjs':leaves.read,'cloud-save.mjs':leaves.save,'month-cas.mjs':leaves.month}))write(name,source);
  write('ci/backup-generation.mjs',integrateEpochNativeBackup(read('ci/backup-generation.mjs')));
 }
 // Named public exports only; one reviewed, self-contained ESM file.
 const exports={
 'payroll-form-ui':['mayLeavePayrollDraft'],'monthly-editor':['createMonthlyIncomeEditor','incomeSignature','reviewedIncomeRecord'],
 'monthly-detail-ledger':['validateMonthlyMarker'],'monthly-detail-transport':['loadMonthlyDetailGuard','saveMonthlyDetail'],
 'annual-store':['createAnnualStore'],'payroll-details':['attachPayrollDetails','validatePersonalDetails'],
 'annual-editor':['createAnnualTaxPanel'],'annual-backup':['isAnnualKey','validateAnnualEntry','annualRestoreReview','requireAnnualPreview','validateAllAnnualLedgers','validateAllMonthlyDetailLedgers'],
 'isolated-client':['createIsolatedReader']
 };
 if(guarded){
  exports['epoch-leaf-transport']=['guardedLeafRead','guardedLeafPut'];
  exports['write-epoch-prototype']=['prepareEpochWrite','requireWriteEpoch','householdData'];
  exports['history-anchors']=['verifyHistoryRoot','planAnchoredRoot','putAnchoredRoot'];
 }
 fs.writeFileSync(path.join(assetDir,'entry.mjs'),Object.entries(exports).map(([m,n])=>'export {'+n.join(',')+'} from "./'+m+'.mjs";').join('\n'));
 const esDir=path.join(assetDir,'esbuild');fs.mkdirSync(esDir);
 run('tar',['-xzf',path.resolve(bundler),'-C',esDir]); // tarball hash already checked above
 run(path.join(esDir,'package/bin/esbuild'),[path.join(assetDir,'entry.mjs'),'--bundle','--format=esm','--platform=browser','--target=chrome140','--minify','--legal-comments=inline','--outfile='+path.join(work,'payroll-feature.mjs')]);
 const consolidate=s=>s.replace(/import \{([^}]+)\} from "\.\/payroll-import\/[^"]+\.mjs";\n/g,(_,names)=>'import {'+names+'} from "./payroll-feature.mjs";\n');
 let html=integrateBackupHtml(integrateAnnual(integrateMonthly(read('index.html'),{enableDetails:true,useLedger:true}),{useLedger:true,useMonthlyLedger:true}));
 // Both expense editors share a fixed modal. Mount it at body level so
 // animated/transformed tab containers and bottom navigation cannot clip it.
 const expenseStart=html.indexOf('function tkExpenseFormLayout('),expenseEnd=html.indexOf('\nfunction ',expenseStart+1);
 assert(expenseStart>=0&&expenseEnd>expenseStart&&html.includes('var QM=oC.exports'));
 let expense=html.slice(expenseStart,expenseEnd);
 expense=once(expense,'return u.jsxs(A.Fragment,{children:[\nu.jsx("div",{style:{position:"fixed",inset:0,','return QM.createPortal(u.jsxs(A.Fragment,{children:[\nu.jsx("div",{className:"tk-expense-overlay",style:{position:"fixed",inset:0,');
 expense=once(expense,'role:"dialog","aria-label":dialogLabel','role:"dialog","aria-modal":true,"aria-label":dialogLabel');
 assert(expense.trimEnd().endsWith(']});}'));
 expense=expense.replace(/\]\}\);\}\s*$/,'] }),document.body); }\n');
 html=html.slice(0,expenseStart)+expense+html.slice(expenseEnd);
 // Initial annual creation writes are allowed solely on the synthetic staging
 // origin. Production release is intentionally not capable of this write.
 html=once(html,'createMonthlyIncomeEditor(A,u)','createMonthlyIncomeEditor(A,u,null)');
 html=once(html,'createAnnualTaxPanel(A,u,TkAnnualTaxStore)','createAnnualTaxPanel(A,u,TkAnnualTaxStore,null)');
 html=once(html,'saveExpected:(key,expected,raw,uid)=>{tkRequireReadSession(uid);','saveExpected:(key,expected,raw,uid)=>{if(!window.APP_VERSION.endsWith("-STAGING")||!["https://tokuhara-kakeibo-staging.web.app","https://tokuhara-kakeibo-staging.firebaseapp.com","http://127.0.0.1:8787","http://localhost:8787"].includes(location.origin))throw Error("年次登録は検証環境のみ");tkRequireReadSession(uid);');
 // Production preview is a separate, non-deployable build. Only the exact
 // reviewed production URL, client configuration and release version admit writes.
 if(productionPreview){
  const stageGate='function tkPayrollStagingAllowed(){return typeof window.APP_VERSION==="string"&&window.APP_VERSION.endsWith("-STAGING")&&["https://tokuhara-kakeibo-staging.web.app","https://tokuhara-kakeibo-staging.firebaseapp.com","http://127.0.0.1:8787","http://localhost:8787"].includes(location.origin);}';
  const productionGate='function tkPayrollStagingAllowed(){return window.APP_VERSION==='+JSON.stringify(version)+'&&location.origin==="https://tdragon-nogardt.github.io"&&["/tokuhara-kakeibo/","/tokuhara-kakeibo/index.html"].includes(location.pathname)&&Yue.projectId==="tokuhara-kakeibo"&&Yue.databaseURL==="https://tokuhara-kakeibo-default-rtdb.firebaseio.com";}';
  html=once(html,stageGate,productionGate);
  html=once(html,'if(!window.APP_VERSION.endsWith("-STAGING")||!["https://tokuhara-kakeibo-staging.web.app","https://tokuhara-kakeibo-staging.firebaseapp.com","http://127.0.0.1:8787","http://localhost:8787"].includes(location.origin))throw Error("年次登録は検証環境のみ");tkRequireReadSession(uid);','if(!tkPayrollStagingAllowed())throw Error("年次登録は承認済み本番環境のみ");tkRequireReadSession(uid);');
  html=html.replaceAll("tkPayrollStagingAllowed","tkPayrollReleaseAllowed");
 }
 // Blob navigation uses the exact verified bytes rather than a second network request.
 // Parent must allow the exact sandbox script hash and its blob worker; never
 // allow blob scripts in the parent script-src. CSP hashing is re-done below.
 html=once(html,"; script-src-attr 'none'\" />","; script-src-attr 'none'; worker-src 'self' blob:\" />");
 write('index.html',consolidate(html));
 write('backup-integrity.mjs',consolidate(integrateBackupIntegrity(read('backup-integrity.mjs'))));
 write('backup-transport.mjs',consolidate(backupTransport));
 let files=read('ci/public-files.mjs');
 files=once(files,"'onesync-panel.mjs'","'onesync-panel.mjs','payroll-feature.mjs'");
 files=once(files,"'nextphase.html'","'nextphase.html',"+JSON.stringify(sandboxName));
 write('ci/public-files.mjs',files);
 let sw=read('sw.js');
 sw=once(sw,'"./onesync-panel.mjs"]','"./onesync-panel.mjs","./payroll-feature.mjs","./'+sandboxName+'"]');
 sw=once(sw,'  if(event.data?.type==="TK_SHELL_VERSION")',`  if(event.data?.type==="TK_PAYROLL_SHELL"){
    const p="./${sandboxName}",url=shellUrl(p,CACHE_VERSION);
    const ok=event.data.version===CACHE_VERSION&&event.data.path===new URL(url).pathname&&event.data.integrity===SHELL_INTEGRITY[p];
    event.ports?.[0]?.postMessage({ok,version:CACHE_VERSION});return;
  }
  if(event.data?.type==="TK_SHELL_VERSION")`);
 // Validate cached sandbox bytes on every use (not just installation).
 sw=once(sw,'      if(stored)return stored;',`      if(stored){
        if(path==="./${sandboxName}"){
          const digest=await crypto.subtle.digest("SHA-256",await stored.clone().arrayBuffer());
          const actual="sha256-"+btoa(String.fromCharCode(...new Uint8Array(digest)));
          if(actual!==SHELL_INTEGRITY[path])return unavailable();
        }
        return stored;
      }`);
 write('sw.js',sw);
 fs.rmSync(assetDir,{recursive:true,force:true});
 let prep=read('ci/prepare-release-shell.mjs');
 prep=once(prep,`+hashes.map(m=>"'"+sri(m[2])+"'").join(' ');`,`+hashes.map(m=>"'"+sri(m[2])+"'").join(' ')+" '${sandboxScriptHash}'";`);
 write('ci/prepare-release-shell.mjs',prep);
 adaptReleaseTests(work);
 if(guarded)adaptGuardedReleaseTests(work);
 run(process.execPath,[path.join(work,'ci/prepare-release-shell.mjs'),work,version]);
 if(guarded){
  fs.writeFileSync(path.join(work,'GUARDED-DEVELOPMENT-ONLY.txt'),'LOCAL ONLY. Rules activation, archive integration and production acceptance are incomplete. Do not deploy.\n');
  // Deliberately invalidate deployment/staging commands without affecting
  // the locally testable release modules; this mode is not a deliverable.
  fs.rmSync(path.join(work,'firebase.json'),{force:true});
  fs.rmSync(path.join(work,'ci/build-staging.mjs'),{force:true});
 }
 if(productionPreview){
  fs.writeFileSync(path.join(work,'PRODUCTION-PREVIEW-NOT-APPROVED.txt'),'NON-DEPLOYABLE LOCAL PREVIEW. Production rules, backup, epoch and release activation require independent approval and checks. Do not publish.\n');
  fs.rmSync(path.join(work,'.github'),{recursive:true,force:true});
 }
 fs.renameSync(work,out);
 console.log('LOCAL ONLY: '+out+(productionPreview?'; production preview; not authorized to deploy.':'; annual writes staging-only; monthly detail writes staging-only.'));
}finally{if(fs.existsSync(work))fs.rmSync(work,{recursive:true,force:true});}
