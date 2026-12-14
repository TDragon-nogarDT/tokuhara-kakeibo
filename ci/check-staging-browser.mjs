// Run exact downloaded staging bytes on the staging-approved localhost origin.
// Fresh ephemeral browser, no sign-in, no real data. External browser network is blocked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {publicFiles,shellPaths} from './public-files.mjs';
const [root,playwright,chrome]=process.argv.slice(2);
const {chromium}=await import(pathToFileURL(playwright).href);
const base='http://localhost:8787';
let hits=[];
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,base).pathname.slice(1)||'index.html';
 if(req.method!=='GET'||!publicFiles.includes(name)){res.writeHead(404);res.end();return;}
 hits.push(name);
 res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});
 res.end(fs.readFileSync(path.join(root,name)));
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(8787,resolve)});
let browser;
try{
 browser=await chromium.launch({executablePath:chrome,headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--disable-background-networking','--no-proxy-server']});
 for(const [label,viewport] of [['mobile',{width:390,height:844}],['desktop',{width:1366,height:768}]]){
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
   assert.equal(await page.getByRole('button',{name:'ログイン',exact:true}).count(),1);
   assert.match(await page.title(),/検証環境.*BACKUP-TRANSPORT-RC1-STAGING/);
   const state=await page.evaluate(async()=>{
    await navigator.serviceWorker.ready;
    return {version:window.APP_VERSION,ribbon:getComputedStyle(document.body,'::after').content,manifest:JSON.parse(decodeURIComponent(document.querySelector('link[rel=manifest]').href.split(',').slice(1).join(',')))};
   });
   assert.equal(state.version,'v2026.12.15.BACKUP-TRANSPORT-RC1-STAGING');
   assert.match(state.ribbon,/本番データは使用しない/);
   assert.equal(state.manifest.start_url,'/');assert.equal(state.manifest.display,'standalone');
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{timeout:15000});
   const expected='tokuhara-kakeibo-staging-'+state.version;
   const snapshot=()=>page.evaluate(async name=>({names:await caches.keys(),urls:(await (await caches.open(name)).keys()).map(r=>r.url)}),expected);
   let cache=await snapshot();
   assert.deepEqual(cache.names,[expected]);
   assert.deepEqual(cache.urls.sort(),shellPaths.map(p=>new URL(p,base+'/').href).sort());
   await page.evaluate(async()=>{await caches.open('tokuhara-kakeibo-staging-v2026.12.01.OLD-STAGING');await caches.open('unrelated-cache')});
   // New context covers clean install; activation cleanup of old cache is tested in VM, not simulated by changing live worker.
   await context.setOffline(true);
   const count=hits.length;
   await page.reload({waitUntil:'load',timeout:30000});
   await page.locator('input[type=email]').waitFor({state:'visible',timeout:20000});
   assert.equal(await page.evaluate(()=>window.APP_VERSION),state.version);
   assert.equal(hits.length,count,'offline reload unexpectedly reached local server');
   await context.setOffline(false);
   await page.reload({waitUntil:'load',timeout:30000});
   await page.locator('input[type=email]').waitFor({state:'visible',timeout:20000});
   assert.deepEqual(errors,[]);
   console.log('PASS: '+label+' login shell, version/ribbon, PWA manifest, real service worker cache, offline reload and online recovery; external requests blocked='+blocked.length);
  }finally{await context.close();}
 }
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
