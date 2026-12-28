// Run reviewed staging bytes on the staging-approved localhost origin.
// Fresh ephemeral browser, no sign-in, no real data. External browser network is blocked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {publicFiles,shellPaths} from './public-files.mjs';
import {versionedShellPaths,replaceImportMap,replaceShellIntegrity,sri} from './release-shell.mjs';
const [root,playwright,chrome,expectedVersion]=process.argv.slice(2);
assert(/^v[0-9A-Za-z.-]+-STAGING$/.test(expectedVersion||""),"Explicit expected staging version required");
// Reject a mismatched candidate before creating a browser or localhost server.
const candidate=fs.readFileSync(path.join(root,'index.html'),'utf8'),sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
assert.equal(candidate.match(/window\.APP_VERSION\s*=\s*"([^"]+)"/)?.[1],expectedVersion,"Candidate application version mismatch");
assert.equal(sw.match(/const CACHE_VERSION\s*=\s*"([^"]+)"/)?.[1],expectedVersion,"Candidate cache version mismatch");
const {chromium}=await import(pathToFileURL(playwright).href);
const base='http://localhost:8787';
let hits=[];
const files=Object.fromEntries(publicFiles.map(n=>[n,fs.readFileSync(path.join(root,n),'utf8')]));
const versioned=candidate.includes('<script type="importmap">');
const expectedPaths=versioned?versionedShellPaths(expectedVersion):shellPaths;
// A distinct, entirely synthetic predecessor. Same app code, but different version and module bytes.
let oldFiles=null,oldVersion='v2026.12.19.SYNTHETIC-PREDECESSOR-STAGING',served=files,corrupt=false;
if(versioned){
 oldFiles={...files,'finance-core.mjs':files['finance-core.mjs']+'\n// synthetic predecessor\n'};
 let oldHtml=candidate.replaceAll(expectedVersion,oldVersion);
 oldHtml=replaceImportMap(oldHtml,oldFiles,oldVersion);
 const scripts=h=>[...h.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
 const before=scripts(candidate),after=scripts(oldHtml);
 assert.equal(before.length,after.length);
 for(let i=0;i<before.length;i++)if(before[i][2]!==after[i][2]){
  oldHtml=oldHtml.replace("'"+sri(before[i][2])+"'","'"+sri(after[i][2])+"'");
 }
 oldFiles['index.html']=oldHtml;
 oldFiles['sw.js']=replaceShellIntegrity(sw.replace(expectedVersion,oldVersion),oldFiles);
}
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,base).pathname.slice(1)||'index.html';
 if(req.method!=='GET'||!publicFiles.includes(name)){res.writeHead(404);res.end();return;}
 hits.push(name);
 res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});
 res.end(corrupt&&name==='finance-core.mjs'?oldFiles[name]:served[name]);
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(8787,resolve)});
let browser;
try{
 browser=await chromium.launch({executablePath:chrome,headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--disable-background-networking','--no-proxy-server']});
 for(const [label,viewport] of [['narrow-cover',{width:320,height:700}],['mobile',{width:412,height:915}],['unfolded',{width:720,height:850}],['desktop',{width:1366,height:768}]]){
  const context=await browser.newContext({viewport,serviceWorkers:'allow'});
  try{
   const blocked=[],errors=[];
   await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===base&&req.method()==='GET')return route.continue();
    blocked.push(url.origin);return route.abort('blockedbyclient');
   });
   const page=await context.newPage();
   page.on('pageerror',err=>errors.push(err.message));
   await page.goto(base+'/',{waitUntil:'load',timeout:30000});
   await page.locator('input[type=email]').waitFor({state:'visible',timeout:20000});
   await page.locator('input[type=password]').waitFor({state:'visible',timeout:10000});
   const login=page.getByRole('button',{name:'ログイン',exact:true});
   assert.equal(await login.count(),1);
   for(const control of [page.locator('input[type=email]'),page.locator('input[type=password]'),login]){
    await control.scrollIntoViewIfNeeded();
    const box=await control.boundingBox();
    assert(box&&box.width>0&&box.x>=-1&&box.x+box.width<=viewport.width+1,label+' login control outside viewport');
   }
   assert((await page.title()).includes("検証環境")&&(await page.title()).includes(expectedVersion),"Unexpected staging page title");
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000});
   const state=await page.evaluate(async()=>{
    return {version:window.APP_VERSION,ribbon:getComputedStyle(document.body,'::after').content,manifest:JSON.parse(decodeURIComponent(document.querySelector('link[rel=manifest]').href.split(',').slice(1).join(',')))};
   });
   assert.equal(state.version,expectedVersion);
   assert.match(state.ribbon,/本番データは使用しない/);
   assert.equal(state.manifest.start_url,'/');assert.equal(state.manifest.display,'standalone');
   const expected='tokuhara-kakeibo-staging-'+state.version;
   const snapshot=()=>page.evaluate(async name=>({names:await caches.keys(),urls:(await (await caches.open(name)).keys()).map(r=>r.url)}),expected);
   let cache=await snapshot();
   assert.deepEqual(cache.names,[expected]);
   assert.deepEqual(cache.urls.sort(),expectedPaths.map(p=>new URL(p,base+'/').href).sort());
   // Fresh browser offline recovery, then a warm online reload.
   await context.setOffline(true);
   const count=hits.length;
   await page.reload({waitUntil:'load',timeout:30000});
   await page.locator('input[type=email]').waitFor({state:'visible',timeout:20000});
   assert.equal(await page.evaluate(()=>window.APP_VERSION),state.version);
   assert.equal(hits.length,count,'offline reload unexpectedly reached local server');
   await context.setOffline(false);
   const staticCount=hits.filter(n=>n!=='sw.js').length;
   await page.reload({waitUntil:'load',timeout:30000});
   await page.locator('input[type=email]').waitFor({state:'visible',timeout:20000});
   if(versioned)assert.equal(hits.filter(n=>n!=='sw.js').length,staticCount,'Warm reload reached static file server');
   assert.deepEqual(errors,[]);
   console.log('PASS: '+label+' login shell, version/ribbon, PWA manifest, real service worker cache, offline reload and online recovery; external requests blocked='+blocked.length);
  }finally{await context.close();}
 }
 if(versioned){
  served=oldFiles;
  const context=await browser.newContext({serviceWorkers:'allow'});
  try{
   await context.route('**/*',route=>new URL(route.request().url()).origin===base&&route.request().method()==='GET'?route.continue():route.abort('blockedbyclient'));
   const page=await context.newPage();
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/');
   await page.locator('input[type=email]').waitFor({state:'visible',timeout:20000});
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000});
   assert.equal(await page.evaluate(()=>window.APP_VERSION),oldVersion);
   const oldKey='tokuhara-kakeibo-staging-'+oldVersion,newKey='tokuhara-kakeibo-staging-'+expectedVersion;
   await page.locator('input[type=email]').fill('synthetic@example.invalid');
   // Simulate a partially deployed release: the new SW is served, one module is stale.
   const reuseAsset=publicFiles.find(n=>/^[a-z0-9-]+-[a-f0-9]{64}\.html$/.test(n));
   const reuseEnabled=sw.includes('verifiedPreviousResponse')&&reuseAsset;
   const priorHits=()=>hits.filter(n=>n===reuseAsset).length;
   const beforeUpdate=priorHits();
   served=files;corrupt=true;
   const rejected=await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    return new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>reject(Error('No install failure observed')),20000);
     registration.addEventListener('updatefound',()=>{
      const worker=registration.installing;
      const check=()=>{if(worker.state==='redundant'||worker.state==='activated'){clearTimeout(timer);resolve(worker.state);}};
      worker.addEventListener('statechange',check);check();
     },{once:true});
     registration.update().catch(reject);
    });
   });
   assert.equal(rejected,'redundant','Corrupt release must not activate');
   if(reuseEnabled)assert.equal(priorHits(),beforeUpdate,'Unchanged asset should not be re-fetched even on rejected update');
   assert.deepEqual(await page.evaluate(()=>caches.keys()),[oldKey]);
   assert.equal(await page.evaluate(()=>window.APP_VERSION),oldVersion);
   assert.equal(await page.locator('input[type=email]').inputValue(),'synthetic@example.invalid');
   // After complete bytes are available, update without reloading the open document.
   corrupt=false;
   await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update();});
   await page.waitForFunction(()=>window.__tkShellUpdateReady===true,null,{timeout:20000});
   assert.equal(await page.evaluate(()=>window.APP_VERSION),oldVersion);
   assert.equal(await page.locator('input[type=email]').inputValue(),'synthetic@example.invalid');
   assert.deepEqual((await page.evaluate(()=>caches.keys())).sort(),[oldKey,newKey].sort());
   if(reuseEnabled){
    assert.equal(priorHits(),beforeUpdate,'Unchanged asset must not be fetched again during a correct update');
    const digest=await page.evaluate(async({key,name})=>{
     const response=await (await caches.open(key)).match('/'+name);
     if(!response)return null;
     const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer()));
     return Array.from(sum,b=>b.toString(16).padStart(2,'0')).join('');
    },{key:newKey,name:reuseAsset});
    assert.equal(digest,reuseAsset.match(/-([a-f0-9]{64})\.html$/)[1]);
    console.log('PASS: actual Chromium update reused '+Buffer.byteLength(files[reuseAsset])+' unchanged uncompressed bytes with exact digest and no extra HTTP request');
   }
   const prior=await page.evaluate(async v=>await (await fetch('./finance-core.mjs?v='+v)).text(),oldVersion);
   assert.equal(prior,oldFiles['finance-core.mjs'],'Open tab must receive its own prior version');
   const miss=await page.evaluate(async()=> (await fetch('./finance-core.mjs?v=v2026.12.01.UNKNOWN-STAGING')).status);
   assert.equal(miss,503);
   await page.reload({waitUntil:'load',timeout:30000});
   await page.locator('input[type=email]').waitFor({state:'visible',timeout:20000});
   assert.equal(await page.evaluate(()=>window.APP_VERSION),expectedVersion);
   assert.deepEqual(errors,[]);
   console.log('PASS: incomplete release rejected, previous release remained active, input preserved, prior module retained, explicit reload opens complete new release');
  }finally{corrupt=false;served=files;await context.close();}
 }
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
