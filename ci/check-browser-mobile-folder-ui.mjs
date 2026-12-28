// Local-only browser test. No real account, network or production deployment.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const [driver,chrome]=process.argv.slice(2);
const {chromium}=driver?await import(pathToFileURL(driver).href):require('playwright');
const root=new URL('../',import.meta.url);
const allowed=new Set(['/ci/check-browser-mobile-folder.html','/ci/check-browser-mobile-folder.mjs','/ci/browser-mobile-backup.mjs','/ci/browser-local-backup.mjs','/backup-integrity.mjs','/payroll-feature.mjs','/ci/check-browser-local-store.html','/ci/browser-local-store.mjs','/onesync-crypto.mjs','/onesync-store.mjs','/onesync-controller.mjs','/ci/check-onesync-persistence.html']);
const server=createServer(async(req,res)=>{
 if(req.method!=='GET'||!allowed.has(req.url)){res.writeHead(404).end();return}
 try{const bytes=await readFile(fileURLToPath(new URL(req.url.slice(1),root)));
 res.writeHead(200,{'Content-Type':req.url.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(bytes)}
 catch{res.writeHead(500).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 browser=await chromium.launch({executablePath:chrome||process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--disable-background-networking','--no-proxy-server']});
 const origin='http://127.0.0.1:'+server.address().port;
 const newIsolatedPage=async(options={})=>{
  const context=await browser.newContext({serviceWorkers:'block',...options});
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   return url.origin===origin&&req.method()==='GET'&&allowed.has(url.pathname)&&!url.search?route.continue():route.abort('blockedbyclient');
  });
  return context.newPage();
 };
 const page=await newIsolatedPage({acceptDownloads:true,viewport:{width:412,height:915},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/ci/check-browser-mobile-folder.html');
 await page.locator('#prepare').click();
 await page.waitForFunction(()=>!document.getElementById('download').disabled);
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download').click()]);
 const name=download.suggestedFilename(),file=await download.path(),bytes=await readFile(file);
 assert.match(name,/^tk-kakeibo-[0-9a-f-]{36}\.tkb$/);
 assert(!bytes.includes('synthetic-only'));
 assert.match(await page.locator('#handoff').textContent(),/未確認/);
 await page.locator('#restore').setInputFiles({name,mimeType:'application/octet-stream',buffer:bytes});
 await page.waitForFunction(()=>document.getElementById('result').textContent.startsWith('合格'));
 const corrupt=Buffer.from(bytes);corrupt[10]^=1;
 await page.locator('#restore').setInputFiles({name,mimeType:'application/octet-stream',buffer:corrupt});
 await page.waitForFunction(()=>document.getElementById('result').textContent.startsWith('不合格'));
 assert.deepEqual(errors,[]);
 // Exercise direct-folder logic with a simulated picker, not Android's OS picker.
 await page.addInitScript(()=>{
  const files=new Map();
  window.showDirectoryPicker=async opts=>{
   if(opts.mode!=='readwrite')throw Error('MODE');
   return {kind:'directory',name:'OneSyncFiles',queryPermission:async()=> 'granted',
    async getFileHandle(name,options={}){
     if(!files.has(name)){if(!options.create)throw new DOMException('missing','NotFoundError');files.set(name,new Uint8Array())}
     return {getFile:async()=>new File([files.get(name)],name),createWritable:async()=>({
      write:async bytes=>files.set(name,bytes.slice()),close:async()=>{},abort:async()=>{}})};
    }};
  };
 });
 await page.reload();
 await page.locator('#prepare').click();
 await page.waitForFunction(()=>!document.getElementById('folder').disabled);
 await page.locator('#folder').click();
 await page.waitForFunction(()=>document.getElementById('handoff').textContent.includes('保存・復号照合済み'));
 assert.equal(await page.locator('#download').isDisabled(),true);
 assert.deepEqual(errors,[]);
 console.log('PASS: Chromium direct-folder flow with simulated picker; native Android picker unverified');
 console.log('PASS: local Chromium synthetic UI, download, matching file verification, tamper rejection');
 const storePage=await newIsolatedPage();
 await storePage.goto('http://127.0.0.1:'+server.address().port+'/ci/check-browser-local-store.html');
 await storePage.waitForFunction(()=>document.getElementById('status').textContent!=='RUNNING');
 const status=await storePage.locator('#status').textContent();
 assert.match(status,/^PASS:/);console.log(status);
 const persistencePage=await newIsolatedPage();
 await persistencePage.goto('http://127.0.0.1:'+server.address().port+'/ci/check-onesync-persistence.html');
 await persistencePage.waitForFunction(()=>/^(PASS|FAIL):/.test(document.getElementById('status')?.textContent||''));
 const persistence=await persistencePage.locator('#status').textContent();assert.match(persistence,/^PASS:/);console.log(persistence);
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
