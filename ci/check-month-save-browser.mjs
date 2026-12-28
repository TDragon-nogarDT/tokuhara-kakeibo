// Run the actual bundled shared-month handlers and release modules in a real Chromium
// using a synthetic harness, browser storage, and intercepted REST. No Firebase,
// sign-in, production requests, or real data. This does not drive the signed-in UI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [root,playwright,chrome]=process.argv.slice(2);
const {chromium}=await import(pathToFileURL(playwright).href);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const extract=(a,b)=>{
 const i=html.indexOf(a),j=html.indexOf(b,i+a.length);
 assert(i>=0&&j>i&&html.indexOf(a,i+1)===-1,a);
 return html.slice(i,j);
};
const wiring=extract('async function tkWithMonthLock(month,work){','// Full restoration must be atomic');
const refresh=extract('tkRefreshMonthPending=month=>{',',Gu=async()=>{');
const handlers=extract('tkResolveMonthPending=async()=>{',',vN=async()=>');
assert(html.includes('onClick:tkResolveMonthPending'));
assert(html.includes('window.addEventListener("storage",refresh);'));
assert(html.includes('tkMonthLoaded.current={month,raw};tkRefreshMonthPending(month);'));
const month='2026-12',initial=JSON.stringify({variableExpenses:[],fixedOverrides:{}}),base='http://localhost:8788';
let releasePut,putGate;let raw=initial,etag=1,puts=0,gets=0,mode='success',readback=false;
const harness=`
import {readMonthCasState,putMonthCasState,monthSaveMarkers,finishMonthSave,acknowledgeMonthSaveMarkers,saveVerifiedMonthCasState,MONTH_SAVE_UNKNOWN} from "/month-cas.mjs";
import {validateJointMonthChange as tkValidateJointMonthChange,createVersionedMonth as tkCreateVersionedMonth} from "/month-integrity.mjs";
const C="2026-12",R={},$=false,t={email:"test@example.invalid"};
const tkSelectedMonth={current:C},tkAssertMonthOpen=async()=>{},tkAssertMaster=()=>{};
const tkMonthBusy={current:false},tkLoadSeq={current:1},tkMonthLoaded={current:null};
const tkRequireReadSession=expected=>{if(expected!==undefined&&expected!=="browser-test")throw Error("auth");return "browser-test"};
const getAuthTok=async()=>"synthetic",getAppCheckTok=async()=>"synthetic",Yue={databaseURL:location.origin+"/api"},S0=m=>m,pr=m=>m;
let D,pending="",confirm=true,notices=[],cacheWrites=0,confirms=0;
const W=()=>{},O=v=>{D=v},Yr=(msg,type)=>notices.push({msg,type}),setTkMonthPending=v=>{pending=v;document.querySelector("#pending").textContent=v};
const tokLocalCacheKey=()=>null,writeMonthCache=()=>{cacheWrites++},i=()=>"",r=()=>{},fr=async()=>{},le=()=>{},Rm=x=>x,pi=async()=>{confirms++;return confirm};
const q=null,U=()=>{},X={current:null};
${wiring}
const ${refresh},${handlers};
const current=await tkGetMonthCasState(C);D=JSON.parse(current.raw);tkMonthLoaded.current={month:C,raw:current.raw};
tkRefreshMonthPending(C);window.addEventListener("storage",()=>tkRefreshMonthPending(C));
window.test={
 async add(){try{await pN({name:"synthetic expense",date:"2026-12-01",method:"test",total:100,tocchan:50,sae:50});return "ok"}catch(e){return String(e.message||e)}},
 async resolve(value){confirm=value;await tkResolveMonthPending();return {pending,confirms,notices}},
 state(){return {pending,count:D.variableExpenses.length,cacheWrites,markers:monthSaveMarkers(localStorage,"browser-test",C),notices,confirms}}
};
`;
const served=['/month-cas.mjs','/month-integrity.mjs'];
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,base).pathname;
 if(req.method!=='GET'){res.writeHead(405);res.end();return;}
 if(name==='/'){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  res.end('<!doctype html><title>Synthetic browser finance test</title><div id="pending"></div><script type="module" src="/harness.mjs"></script>');return;
 }
 if(name==='/harness.mjs'){
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(harness);return;
 }
 if(served.includes(name)){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(root,name.slice(1))));return;}
 res.writeHead(404);res.end();
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(8788,resolve)});
let browser;
try{
 browser=await chromium.launch({executablePath:chrome,headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--disable-background-networking','--no-proxy-server']});
 for(const [label,scenario] of [['success','success'],['lost-put-response','commit-lost'],['committed-http-500','commit-500'],['unknown-readback','readback-lost'],['unknown-no-commit','no-commit-lost'],['conflict','conflict'],['tab-closed','tab-closed']]){
  raw=initial;etag=1;puts=0;gets=0;mode=scenario;readback=false;
  const context=await browser.newContext({serviceWorkers:'block'});
  try{
   const errors=[];
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==base)return route.abort('blockedbyclient');
    if(!url.pathname.startsWith('/api/'))return req.method()==='GET'?route.continue():route.abort('blockedbyclient');
    assert.equal(url.pathname,'/api/'+month+'.json');assert.equal(url.searchParams.get('auth'),'synthetic');
    const headers=req.headers();assert.equal(headers['x-firebase-appcheck'],'synthetic');
    if(req.method()==='GET'){
     gets++;assert.equal(headers['x-firebase-etag'],'true');
     if(readback&&mode==='readback-lost')return route.abort('failed');
     return route.fulfill({status:200,headers:{etag:String(etag),'content-type':'application/json'},body:JSON.stringify(raw)});
    }
    assert.equal(req.method(),'PUT');puts++;if(putGate)await putGate;
    if(mode==='conflict'||headers['if-match']!==String(etag))return route.fulfill({status:412});
    if(mode!=='no-commit-lost'){raw=JSON.parse(req.postData());etag++;}
    readback=true;
    if(['commit-lost','no-commit-lost'].includes(mode))return route.abort('failed');
    if(mode==='tab-closed')return route.fulfill({status:200,body:'null'}).catch(()=>{});
    return route.fulfill({status:mode==='commit-500'?500:200,contentType:'application/json',body:'null'});
   });
   const open=async()=>{const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'/');await p.waitForFunction(()=>!!window.test);return p};
   const page=await open(),viewer=await open(),state=p=>p.evaluate(()=>window.test.state());
   const count=()=>JSON.parse(raw).variableExpenses.length;
   if(scenario==='tab-closed'){
    putGate=new Promise(r=>releasePut=r);
    const saving=page.evaluate(()=>window.test.add()).catch(()=>null);
    try{
     await viewer.waitForFunction(()=>window.test.state().markers.length===1);
     const deadline=Date.now()+10000;
     while(!puts&&Date.now()<deadline)await new Promise(r=>setTimeout(r,10));
     assert.equal(puts,1,'Initiating tab did not issue its single PUT');
     await page.close();
     await saving;
     // Closing a tab does not synchronously release its native Web Lock.
     await viewer.waitForFunction(async()=>!(await navigator.locks.query()).held.some(l=>l.name==='tk_month_write_v1:browser-test:2026-12'),null,{timeout:10000});
     assert.equal((await state(viewer)).markers.length,1);
     assert.match(await viewer.evaluate(()=>window.test.add()),/保存結果が未確定/);
     assert.equal(puts,1);
    }finally{releasePut();putGate=null;}
    // Model a server that commits after the initiating tab has closed.
    await viewer.waitForFunction(()=>window.test.state().markers.length===1);
    await viewer.reload();await viewer.waitForFunction(()=>!!window.test);
    assert.equal((await state(viewer)).pending,'pending');
    assert.match(await viewer.evaluate(()=>window.test.add()),/保存結果が未確定/);
    assert.equal(puts,1);
    console.log('PASS: closed initiating tab retains journal and blocks automatic retry');
    continue;
   }
   if(scenario==='success'){
    putGate=new Promise(r=>releasePut=r);
    const saving=page.evaluate(()=>window.test.add());
    try{
     await viewer.waitForFunction(()=>window.test.state().markers.length===1);
     assert.match(await viewer.evaluate(()=>window.test.add()),/別タブ/);
     const resolution=await viewer.evaluate(()=>window.test.resolve(true));
     assert.equal(resolution.confirms,0);assert.match(resolution.notices.at(-1).msg,/別タブ/);
     assert.equal((await state(viewer)).markers.length,1);
    }finally{releasePut();putGate=null;}
    assert.equal(await saving,'ok');assert.equal(puts,1);assert.equal(count(),1);
    console.log('PASS: native Web Locks blocks concurrent save and acknowledgement');
    continue;
   }
   const result=await page.evaluate(()=>window.test.add());
   assert.equal(puts,1,label+' must emit a single PUT');
   if(['success','commit-lost','commit-500'].includes(scenario)){
    assert.equal(result,'ok');assert.equal(count(),1);const s=await state(page);assert.equal(s.count,1);assert.equal(s.cacheWrites,1);assert.equal(s.markers.length,0);
   }else if(scenario==='conflict'){
    assert.match(result,/別端末/);assert.equal(count(),0);assert.equal((await state(page)).markers.length,0);
   }else{
    assert.match(result,/保存結果が未確定/);
    const s=await state(page);assert.equal(s.cacheWrites,0);assert.equal(s.markers.length,1);assert.equal(s.pending,'pending');
    assert(!s.markers[0].includes('synthetic expense'));
    await viewer.waitForFunction(()=>window.test.state().pending==='pending'); // real storage event in second tab
    assert.match(await viewer.evaluate(()=>window.test.add()),/保存結果が未確定/);assert.equal(puts,1);
    mode='success';readback=false;
    await page.reload();await page.waitForFunction(()=>!!window.test);
    assert.equal((await state(page)).pending,'pending');assert.match(await page.evaluate(()=>window.test.add()),/保存結果が未確定/);assert.equal(puts,1);
    await page.evaluate(()=>window.test.resolve(false));assert.equal((await state(page)).markers.length,1);assert.equal(puts,1);
    const before=count();await page.evaluate(()=>window.test.resolve(true));assert.equal((await state(page)).markers.length,0);assert.equal(puts,1);assert.equal(count(),before);
    await viewer.waitForFunction(()=>window.test.state().pending==='');
    assert.equal(await page.evaluate(()=>window.test.add()),'ok');assert.equal(count(),before+1);assert.equal(puts,2);
   }
   assert.deepEqual(errors,[]);
   console.log('PASS: Chromium '+label+' (actual save functions, intercepted REST and real localStorage)');
  }finally{await context.close();}
 }
 console.log('PASS: monthly save browser harness, cross-tab storage event, reload persistence, explicit read-only release; no external requests');
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve))}
