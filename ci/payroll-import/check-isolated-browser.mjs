import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
const [sandboxPath,driver,chrome,probePath]=process.argv.slice(2);assert(sandboxPath&&driver&&chrome,'Usage: check-isolated-browser.mjs BUILT_HTML PLAYWRIGHT_PATH CHROMIUM_PATH');
const {chromium}=await import(pathToFileURL(driver));
const fixtures=JSON.parse(readFileSync(new URL('./fixtures.json',import.meta.url)));
const sandbox=readFileSync(sandboxPath),probe=probePath&&readFileSync(probePath),client=readFileSync(new URL('./isolated-client.mjs',import.meta.url));
const requests=[];
const server=http.createServer((req,res)=>{
 requests.push(req.url);
 if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<!doctype html><meta http-equiv="Content-Security-Policy" content="script-src \'self\'; script-src-attr \'none\'"><script type="module" src="/client-test.mjs"></script>');}
 else if(req.url==='/client-test.mjs'){res.setHeader('content-type','text/javascript');res.end('import {createIsolatedReader} from "/isolated-client.mjs"; window.createIsolatedReader=createIsolatedReader;window.reader=createIsolatedReader();');}
 else if(req.url==='/isolated-client.mjs'){res.setHeader('content-type','text/javascript');res.end(client);}
 else if(req.url==='/probe.html'&&probe){res.setHeader('content-type','text/html');res.end(probe);}
 else if(req.url==='/payroll-sandbox.html'){res.setHeader('content-type','text/html');res.end(sandbox);}
 else {res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 const context=await browser.newContext({}),page=await context.newPage();
 const unexpected=[];await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===origin&&['/','/client-test.mjs','/isolated-client.mjs','/payroll-sandbox.html','/favicon.ico','/probe.html'].includes(u.pathname)&&!u.search&&route.request().method()==='GET')return route.continue();unexpected.push(u.origin+u.pathname);return route.abort();});
 const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.type());await d.dismiss();});
 await page.goto(origin);await page.waitForFunction(()=>!!window.reader);
 const read=(key,kind)=>page.evaluate(([b,k])=>reader.read(new File([Uint8Array.fromBase64(b)],'synthetic.tkb'),k),[fixtures[key],kind]);
 for(const kind of ['salary','bonus','withholding']){
  const result=await read(kind,kind);assert.equal(result.status,'review',kind+': '+JSON.stringify(result));console.log('PASS extracted '+kind);
  if(kind==='salary'){assert.equal(result.fields.gross.value,500000);assert.equal(result.fields.net.value,385000);assert.equal(result.payMonth.value,'2026-12');}
  if(kind==='bonus'){assert.equal(result.fields.gross.value,1000000);assert.equal(result.fields.net.value,800000);}
  if(kind==='withholding'){assert.equal(result.fields.payment.value,7000000);assert.equal(result.fields.withholdingTax.value,250000);assert.equal(result.year.value,2026);}
  assert.equal(await page.locator('iframe').count(),0);
 }
 for(const [kind,field,amount] of [['salary','gross',500000],['bonus','gross',1000000],['withholding','payment',7000000]]){
  const result=await read(kind+'Table',kind);
  assert.equal(result.status,'review',JSON.stringify(result));
  assert.equal(result.fields[field].value,amount,kind+' table '+JSON.stringify(result.fields));
  console.log('PASS extracted actual table PDF: '+kind);
 }
 const local=await read('salaryLocalTables','salary');
 assert.equal(local.status,'review',JSON.stringify(local));
 assert.equal(local.fields.gross.value,420000);
 assert.equal(local.fields.net.value,332000);
 assert.equal(local.fields.deductionTotal.value,90000);
 assert.equal(local.fields.taxablePay.value,null);
 assert.equal(local.payMonth.value,'2025-10');
 console.log('PASS actual synthetic PDF with alternative title and independent local columns');
 const unconfirmed=await read('salaryUserConfirmed','salary');
 assert.equal(unconfirmed.kindState,'user-confirm',JSON.stringify(unconfirmed));assert.equal(unconfirmed.fields.gross.value,500000);
 const split=await read('salarySplitTitle','salary');
 assert.equal(split.status,'review',JSON.stringify(split));assert.equal(split.kindState,undefined);
 assert.equal((await read('salarySplitTitle','bonus')).status,'manual');
 console.log('PASS actual synthetic PDFs: fragmented title and user-confirmed type');
 const interleaved=await read('salaryInterleaved','salary');
 assert.equal(interleaved.status,'review',JSON.stringify(interleaved));assert.equal(interleaved.fields.gross.value,420000);assert.equal(interleaved.fields.net.value,332000);
 const diag=await read('salaryInterleavedBlocked','salary');
 assert.equal(diag.status,'manual');assert.equal(diag.diagnostic.net,'candidate');assert.notEqual(diag.diagnostic.gross,'candidate');assert(!JSON.stringify(diag).includes('332000'));
 console.log('PASS synthetic PDF interleaved side-table rows and value-free diagnostics');
 for(const key of ['multiPage','empty','restricted','password','encryptedOpen']){assert.equal((await read(key,'salary')).status,'manual');console.log('PASS rejected '+key);}
 assert.equal((await read('salary','bonus')).status,'manual');
 assert.equal((await read('embeddedJavaScript','salary')).fields.gross.value,500000);assert.deepEqual(dialogs,[]);console.log('PASS embedded PDF JavaScript not executed');
 // Verify stale reads, cancellation, deadline, no parent storage changes.
 await page.evaluate(()=>localStorage.setItem('synthetic-marker','untouched'));
 const lifecycle=await page.evaluate(async b=>{
  const f=new File([Uint8Array.fromBase64(b)],'private-name-never-forwarded.pdf');
  let release;const slow={size:f.size,arrayBuffer:()=>new Promise(r=>release=r)};
  let began=false;slow.arrayBuffer=()=>{began=true;return new Promise(r=>release=r);};
  const old=reader.read(slow,'salary');
  const until=Date.now()+5000;while(!began&&Date.now()<until)await new Promise(r=>setTimeout(r,20));
  if(!began)throw Error('slow read not reached');
  const newer=reader.read(f,'salary');const a=await old;release(await f.arrayBuffer());const n=await newer;
  const cancelled=reader.read(f,'salary');reader.cancel();const c=await cancelled;
  const short=window.createIsolatedReader({timeout:50});const t=await short.read({size:10,arrayBuffer:()=>new Promise(()=>{})},'salary');
  const big=await reader.read({size:10485761,arrayBuffer:()=>{throw Error('must not read');}},'salary');
  return {old:a.status,newer:n.status,cancelled:c.status,timeout:t.reason,big:big.reason,frames:document.querySelectorAll('iframe').length,storage:localStorage.getItem('synthetic-marker')};
 },fixtures.salary);
 assert.deepEqual(lifecycle,{old:'cancelled',newer:'review',cancelled:'cancelled',timeout:'timeout',big:'file-size-or-type',frames:0,storage:'untouched'});
 console.log('PASS cancellation, stale response, deadline, file size and application storage');
 if(probe){
  const checks=await page.evaluate(async()=>{
   const frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-scripts');frame.src='/probe.html';
   return await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{frame.remove();reject(Error('probe timeout'));},15000);
    frame.onload=()=>{const channel=new MessageChannel();let ready=false;channel.port1.onmessage=({data})=>{
     if(!ready){ready=true;if(data.status!=='ready'){reject(Error('probe handshake'));return;}
      const bytes=new TextEncoder().encode(location.origin+'/forbidden-probe').buffer;
      channel.port1.postMessage({type:'parse',kind:'salary',bytes},[bytes]);return;}
     clearTimeout(timer);channel.port1.close();frame.remove();resolve(data);
    };frame.contentWindow.postMessage({type:'tk-payroll-init'},'*',[channel.port2]);};document.body.append(frame);
   });
  });
  assert.deepEqual(Object.keys(checks).sort(),['opaque','domAbsent','localStorageAbsent','fetchBlocked','xhrBlocked','importBlocked','indexedDbBlocked','cacheBlocked','evalBlocked','functionBlocked'].sort());
  assert(Object.values(checks).every(x=>x===true),JSON.stringify(checks));
  console.log('PASS worker isolation, active fetch/XHR/import/eval/storage probes blocked');
 }
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert(requests.every(x=>['/','/client-test.mjs','/isolated-client.mjs','/payroll-sandbox.html','/favicon.ico','/probe.html'].includes(x)));
 console.log('PASS isolated browser extraction + rejected PDFs; only static assets requested');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
