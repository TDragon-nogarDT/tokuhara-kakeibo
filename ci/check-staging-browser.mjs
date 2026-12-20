// Run reviewed staging bytes on the staging-approved localhost origin.
// Fresh ephemeral browser, no sign-in, no real data. External browser network is blocked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {publicFiles,shellPaths} from './public-files.mjs';
const [root,playwright,chrome,expectedVersion]=process.argv.slice(2);
assert(/^v[0-9A-Za-z.-]+-STAGING$/.test(expectedVersion||""),"Explicit expected staging version required");
// Reject a mismatched candidate before creating a browser or localhost server.
const candidate=fs.readFileSync(path.join(root,'index.html'),'utf8'),sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
assert.equal(candidate.match(/window\.APP_VERSION\s*=\s*"([^"]+)"/)?.[1],expectedVersion,"Candidate application version mismatch");
assert.equal(sw.match(/const CACHE_VERSION\s*=\s*"([^"]+)"/)?.[1],expectedVersion,"Candidate cache version mismatch");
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
   assert.deepEqual(cache.urls.sort(),shellPaths.map(p=>new URL(p,base+'/').href).sort());
   // Fresh browser only; old-cache migration remains covered by the VM regression test.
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
