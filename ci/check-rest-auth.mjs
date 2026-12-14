// Test actual protected REST helpers without real credentials, network or household data.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
function extract(a,b){
 const start=html.indexOf(a),end=html.indexOf(b,start+a.length);
 assert(start>=0&&end>start&&html.indexOf(a,start+1)===-1,'Review REST test anchor: '+a);
 return html.slice(start,end);
}
const cloud=extract('async function tkCloudGetState(key){','async function Dt(key){');
const month=extract('async function tkGetMonthCasState(month){','// Full restoration must be atomic');
const restore=extract('function tkRestoreDeepEqual(a,b){','function xde(){');
const validBackup={schemaVersion:1,'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}), 'tokuhara-month-2026-01-v2':JSON.stringify({variableExpenses:[]})};
const existing={'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}), 'tokuhara-month-2026-01-v2':JSON.stringify({variableExpenses:[{id:'synthetic'}]})};
function context({appCheck=null,idToken='synthetic-id',kind='cloud',overridePrepare=false}={}){
 const requests=[];let saved='old',root=existing;
 const ctx=vm.createContext({
  navigator:{onLine:true},getAuthTok:async()=>idToken,getAppCheckTok:async()=>appCheck,
  tkCloudPathUrl:()=> 'https://synthetic.invalid/key',S0:x=>'synthetic/'+x,pr:x=>x,Yue:{databaseURL:'https://synthetic.invalid'},Xue:'synthetic/root',
  tkWriteBaselineKey:()=> 'user:key',tkCloudBaselines:new Map([['user:key','old']]),tokLocalCacheKey:()=>null,
  localStorage:{length:0,removeItem(){}},sessionStorage:{setItem(){}},backup:validBackup,
  fetch:async(url,options)=>{
   requests.push({url,options});
   assert.equal(options.cache,'no-store');
   assert.equal(options.headers['X-Firebase-AppCheck'],'synthetic-appcheck');
   const method=options.method||'GET';
   if(method==='PUT'){assert.equal(options.headers['if-match'],'synthetic-etag');if(kind==='restore')root=JSON.parse(options.body);else saved=JSON.parse(options.body);}
   else assert.equal(options.headers['X-Firebase-ETag'],'true');
   return {ok:true,status:200,headers:{get:key=>key==='ETag'?'synthetic-etag':null},json:async()=>kind==='restore'?root:saved};
  }
 });
 vm.runInContext(cloud+month+restore,ctx);
 if(overridePrepare)vm.runInContext('tkPrepareRestoreBackup=async()=>({current:{data:{},etag:"synthetic-etag"},target:{x:"new"},url:"https://synthetic.invalid",appCheck:null})',ctx);
 return {requests,run:expr=>vm.runInContext(expr,ctx,{timeout:1000})};
}
const gets=['tkCloudGetState("key")','tkGetMonthCasState("2026-01")','tkPrepareRestoreBackup(backup)'];
for(const expr of gets){
 const c=context();
 await assert.rejects(()=>c.run(expr),/App Check/);
 assert.equal(c.requests.length,0,'Missing App Check must stop before fetch');
 const empty=context({appCheck:''});await assert.rejects(()=>empty.run(expr),/App Check/);assert.equal(empty.requests.length,0);
 const d=context({idToken:null,appCheck:'synthetic-appcheck'});
 await assert.rejects(()=>d.run(expr));assert.equal(d.requests.length,0);
}
for(const expr of ['tkCloudCasSave("key","new")','tkPutMonthCasState({etag:"synthetic-etag",url:"https://synthetic.invalid"},"new")','tkRestoreBackupAtomically(backup)']){
 const c=context({overridePrepare:expr.startsWith('tkRestore')});
 await assert.rejects(()=>c.run(expr),/App Check/);assert.equal(c.requests.length,0);
}
// Verify the separate non-month PUT guard even if a state provider is substituted.
const stale=context();
stale.run('tkCloudGetState=async()=>({raw:"old",etag:"synthetic-etag",url:"https://synthetic.invalid",appCheck:null})');
await assert.rejects(()=>stale.run('tkCloudCasSave("key","new")'),/App Check/);assert.equal(stale.requests.length,0);
const ok={appCheck:'synthetic-appcheck'};
const c=context(ok);await c.run('tkCloudCasSave("key","new")');assert.equal(c.requests.length,3);
const m=context(ok);await m.run('tkGetMonthCasState("2026-01").then(state=>tkPutMonthCasState(state,"new"))');assert.equal(m.requests.length,2);
const r=context({...ok,kind:'restore'});await r.run('tkRestoreBackupAtomically(backup)');assert.equal(r.requests.length,3);
console.log('PASS: protected REST reads and writes stop before fetch without App Check; authenticated CAS and restore paths retained');
