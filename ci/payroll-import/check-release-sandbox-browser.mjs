// Real service-worker and exact candidate assets. Only localhost and synthetic PDF.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const [root,driver,chrome]=process.argv.slice(2);assert(root&&driver&&chrome);
const {chromium}=await import(pathToFileURL(driver));
const fixtures=JSON.parse(fs.readFileSync(new URL('./fixtures.json',import.meta.url)));
const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const version=sw.match(/const CACHE_VERSION = "([^"]+)";/)[1];
const shell=JSON.parse(sw.match(/^const APP_SHELL = (\[[^\n]+\]);$/m)[1]);
const name=shell.find(x=>x.startsWith('./payroll-sandbox-')).slice(2);
const sandbox=fs.readFileSync(path.join(root,name));
assert.equal(name,'payroll-sandbox-'+createHash('sha256').update(sandbox).digest('hex')+'.html');
const inline=String(sandbox).match(/<script>([\s\S]*?)<\/script>/)?.[1];assert(inline);
const inlineHash='sha256-'+createHash('sha256').update(inline).digest('base64');
assert(String(sandbox).includes("connect-src 'none'")&&String(sandbox).includes("default-src 'none'"));
const requests=[];
const csp=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<meta[^>]+http-equiv="Content-Security-Policy"[^>]+>/i)?.[0];assert(csp);assert(csp.match(/script-src\s+[^;]+/)[0].includes(inlineHash));assert(!csp.match(/script-src\s+[^;]+/)[0].includes('blob:'));assert(csp.includes("worker-src 'self' blob:"));
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');requests.push(u.pathname);
 res.setHeader('cache-control','no-store');
 if(u.pathname==='/test.html'){
  res.setHeader('content-type','text/html');res.end('<!doctype html>'+csp+'<script type="module" src="/test.mjs"></script>');return;
 }
 if(u.pathname==='/test.mjs'){
  res.setHeader('content-type','text/javascript');res.end('import {createIsolatedReader} from "/payroll-feature.mjs?v='+version+'";window.APP_VERSION='+JSON.stringify(version)+';window.reader=createIsolatedReader();window.createIsolatedReader=createIsolatedReader;');return;
 }
 const p=u.pathname==='/'?'index.html':u.pathname.slice(1);
 if(!shell.includes('./'+p)&&p!=='sw.js'){res.statusCode=404;res.end();return;}
 res.setHeader('content-type',p.endsWith('.html')?'text/html': 'text/javascript');
 res.end(fs.readFileSync(path.join(root,p)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 const context=await browser.newContext();const page=await context.newPage();
 await page.goto(origin+'/test.html');await page.waitForFunction(()=>!!window.reader);
 const read=(kind='salary',key=kind)=>page.evaluate(async ([b,k])=>{let reads=0;const bytes=Uint8Array.fromBase64(b);const result=await reader.read({size:bytes.length,arrayBuffer:async()=>{reads++;return bytes.buffer}},k);return {result,reads};},[fixtures[key],kind]);
 let r=await read();assert.equal(r.result.status,'manual');assert.equal(r.reads,0);console.log('PASS no controller: no PDF bytes read');
 await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 let count=requests.filter(p=>p==='/'+name).length;
 r=await read();assert.equal(r.result.status,'review',JSON.stringify(r));assert.equal(r.result.fields.gross.value,500000);assert.equal(r.reads,1);
 assert.equal(requests.filter(p=>p==='/'+name).length,count,'sandbox navigation escaped the controlling worker');
 for(const [kind,field,amount] of [['bonus','gross',1000000],['withholding','payment',7000000]]){r=await read(kind);assert.equal(r.result.status,'review',JSON.stringify(r));assert.equal(r.result.fields[field].value,amount);assert.equal(r.reads,1);assert.equal(await page.locator('iframe').count(),0);}
 r=await read('salary','salaryUserConfirmed');assert.equal(r.result.kindState,'user-confirm');assert.equal(r.result.fields.net.value,385000);assert.equal(r.reads,1);
 assert.equal(requests.filter(p=>p==='/'+name).length,count);
 console.log('PASS exact current worker + cached sandbox: salary, bonus, withholding extracted, no network navigation');
 await page.evaluate(()=>{window.APP_VERSION='v2026.12.01.OLD';window.reader=createIsolatedReader();});
 r=await read();assert.equal(r.result.status,'manual');assert.equal(r.reads,0);console.log('PASS old app/new worker mismatch: no bytes read');
 await page.evaluate(v=>{window.APP_VERSION=v;window.reader=createIsolatedReader();},version);
 await page.evaluate(async name=>{for(const key of await caches.keys()){const c=await caches.open(key);if(await c.match('/'+name))await c.put('/'+name,new Response('<!doctype html><script>window.bad=true</script>',{headers:{'Content-Type':'text/html'}}));}},name);
 r=await read();assert.equal(r.result.status,'manual');assert.equal(r.reads,0);assert.equal(await page.locator('iframe').count(),0);console.log('PASS corrupted cached sandbox: no PDF bytes read');
 console.log('PASS exact release sandbox, current version gate, cache corruption rejection');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
