// Integration test ONLY. The project and endpoints are deliberately hard-coded
// to a demo namespace and loopback. Never use a real UID, token or backup.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {integrateEpochLeaves} from '../integrate-epoch-leaves.mjs';
import {WRITE_EPOCH as k, epochRulePredicate, prepareEpochWrite} from '../write-epoch-prototype.mjs';
const project = 'demo-tk-write-boundary';
const db = 'http://127.0.0.1:19000';
const auth = 'http://127.0.0.1:19099';
const hh = 'households/tokuhara_family_v1';
const data = hh+'/data';
const archive = hh+'/payroll_archive_v1';
const master = 'tokuhara-master-v2';
const month = 'test_month';
const other = 'test_unrelated';
const rec = (generation,payload)=>({generation,payload});
const fixture = {[k]:0,[master]:'{}',[month]:'before',[other]:'preserved'};
let checks=0;
async function request(path,{method='GET',token,body,headers={}}={}){
 const url=new URL(db+'/'+path+'.json');
 url.searchParams.set('ns',project+'-default-rtdb');
 if(token!==undefined && token!=='owner')url.searchParams.set('auth',token);
 if(token==='owner')headers={...headers,Authorization:'Bearer owner'};
 const response=await fetch(url,{method,headers:{...headers,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
 const value=await response.text();
 return {status:response.status,etag:response.headers.get('etag'),value:JSON.parse(value||'null')};
}
async function signUp(email){
 const response=await fetch(auth+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password:'emulator-only-pass-123',returnSecureToken:true}),signal:AbortSignal.timeout(20000)});
 assert.equal(response.status,200,'local Auth sign-up');
 const {localId,idToken}=await response.json();
 assert.match(localId,/^[A-Za-z0-9_-]+$/);assert.equal(typeof idToken,'string');
 return {localId,idToken};
}
async function ok(label,promise){
 const r=await promise;assert.equal(r.status,200,label+': '+JSON.stringify(r.value));checks++;console.log('PASS',label);return r;
}
async function denied(label,promise){
 const r=await promise;assert([401,403].includes(r.status),label+': expected rules denial, got '+r.status+' '+JSON.stringify(r.value));checks++;console.log('PASS',label);return r;
}
const user=await signUp('allowed@example.invalid');
const stranger=await signUp('other@example.invalid');
const allowed=`auth != null && auth.uid === '${user.localId}'`;
const authorize=(rules)=>ok('install synthetic rules',request('.settings/rules',{method:'PUT',token:'owner',body:{rules}}));
const write=(path,body,token=user.idToken,method='PUT',headers={})=>request(path,{method,token,body,headers});
const read=(path,token=user.idToken,headers={})=>request(path,{token,headers});
const admin=(path,body)=>write(path,body,'owner');
const baseRules={households:{tokuhara_family_v1:{data:{'.read':allowed,'.write':allowed}}}};
await denied('closed bootstrap rules',read(data));
await authorize(baseRules);
await ok('seed synthetic data without epoch',admin(data,{[master]:'{}',[month]:'before',[other]:'preserved'}));
await ok('baseline legacy leaf write works',write(data+'/'+month,'legacy'));
await denied('baseline unrelated UID rejected',write(data+'/'+month,'intruder',stranger.idToken));
await denied('baseline unauthenticated read rejected',request(data));
const epochPath="root.child('households').child('tokuhara_family_v1').child('data').child('_write_epoch_v1')";
const prospective="newData.parent().parent().child('data').child('_write_epoch_v1')";
const archiveWrite=`${allowed} && !data.exists() && newData.exists() && newData.hasChildren(['generation','payload']) && ${epochPath}.isNumber() && newData.child('generation').isNumber() && newData.child('generation').val() === ${epochPath}.val() + 1 && ${prospective}.val() === newData.child('generation').val()`;
const candidate={households:{tokuhara_family_v1:{
 data:{'.read':allowed,'.write':`${allowed} && ${epochRulePredicate()}`},
 payroll_archive_v1:{'.read':allowed,'$entry':{
  '.write':archiveWrite,
  generation:{'.validate':'newData.isNumber()'},
  payload:{'.validate':"newData.isString() && newData.val().length > 0"},
  '$other':{'.validate':false}
 }}
}}};
await authorize(candidate);
await denied('uninitialized epoch fails closed',write(data,{...fixture,[k]:1}));
await ok('admin explicitly initializes epoch on synthetic fixture',admin(data,fixture));
await denied('legacy leaf PUT',write(data+'/'+month,'old client'));
await denied('legacy root PUT (epoch retained)',write(data,{...fixture,[month]:'old restore'}));
await denied('legacy root PUT (epoch omitted)',write(data,{[master]:'{}',[month]:'old restore'}));
await denied('legacy leaf PATCH',write(data,{[month]:'old client'},user.idToken,'PATCH'));
await denied('legacy root DELETE',write(data,undefined,user.idToken,'DELETE'));
await denied('legacy leaf DELETE',write(data+'/'+month,undefined,user.idToken,'DELETE'));
await denied('missing master',write(data,{[k]:1}));
await denied('generation skip',write(data,{...fixture,[k]:2}));
await denied('generation rollback',write(data,{...fixture,[k]:-1}));
await denied('unauthenticated new write',request(data,{method:'PUT',body:{...fixture,[k]:1}}));
await denied('other UID new write',write(data,{...fixture,[k]:1},stranger.idToken));
const before=await ok('new client reads ETag',read(data,user.idToken,{'X-Firebase-ETag':'true'}));
assert(before.etag,'missing ETag');
const next=prepareEpochWrite(before.value,{...before.value,[month]:'new'});
await ok('new client conditional root PUT',write(data,next,user.idToken,'PUT',{'if-match':before.etag}));
const stale=await write(data,{...next,[month]:'stale',[k]:2},user.idToken,'PUT',{'if-match':before.etag});
assert.equal(stale.status,412,'valid-generation stale ETag must fail');checks++;console.log('PASS stale ETag returns 412');
await denied('repeated generation',write(data,next));
assert.deepEqual((await ok('readback of new client write',read(data))).value,next);
await denied('standalone append without generation increment',write(archive+'/rev-a',rec(2,'record A')));
const atomic=(rootValue,key,entry,token=user.idToken)=>write(hh,{'data':rootValue,['payroll_archive_v1/'+key]:entry},token,'PATCH');
const second={...next,[k]:2,[month]:'with archive'};
await denied('atomic bad archive shape',atomic(second,'bad',{...rec(2,'record'),extra:'not allowed'}));
assert.equal((await read(data)).value[k],1,'malformed archive must not update root');
assert.equal((await read(archive+'/bad')).value,null);
await denied('atomic mismatched archive generation',atomic(second,'wrong',rec(3,'wrong')));
await ok('atomic root and archive append',atomic(second,'rev-a',rec(2,'record A')));
assert.deepEqual((await read(data)).value,second);
assert.deepEqual((await read(archive+'/rev-a')).value,rec(2,'record A'));
await denied('archive entry overwrite',write(archive+'/rev-a',rec(3,'overwrite')));
await denied('archive payload leaf overwrite',write(archive+'/rev-a/payload','overwrite'));
await denied('archive entry DELETE',write(archive+'/rev-a',undefined,user.idToken,'DELETE'));
await denied('archive ancestor DELETE',write(archive,undefined,user.idToken,'DELETE'));
await denied('household DELETE',write(hh,undefined,user.idToken,'DELETE'));
await denied('unauthenticated archive read',request(archive));
await denied('unrelated UID archive read',read(archive,stranger.idToken));
const third={...second,[k]:3,[month]:'concurrent'};
await denied('atomic existing archive key rejects root update',atomic(third,'rev-a',rec(3,'overwrite')));
assert.equal((await read(data)).value[k],2);
await denied('atomic archive with unauthorized UID',atomic(third,'stranger',rec(3,'intruder'),stranger.idToken));
const results=await Promise.all([atomic(third,'rev-b',rec(3,'record B')),atomic(third,'rev-c',rec(3,'record C'))]);
assert.equal(results.filter(r=>r.status===200).length,1,'exactly one concurrent writer wins');
assert.equal(results.filter(r=>[401,403].includes(r.status)).length,1);
const entries=(await read(archive)).value;
assert.equal(Object.keys(entries).length,2,'losing append must be atomic with denied update');
assert.equal((await read(data)).value[k],3);
checks++;console.log('PASS concurrent multi-path commit: one wins, losing archive not created');
// Explicit limitations: epoch is not a privileged authorization token;
// permitted code may delete/mutate ordinary data, but cannot rewrite archive.
await ok('documented limitation: authorized root write may remove ordinary data',write(data,{[master]:'{}',[k]:4}));
assert.deepEqual((await read(archive+'/rev-a')).value,rec(2,'record A'));
assert.equal((await read(data)).value[other],undefined);
await ok('documented limitation: authorized app may append arbitrary well-shaped payload',atomic({[master]:'{}',[k]:5},'rev-untrusted',rec(5,'not an authenticated tax document')));
await denied('archive append with stale generation',write(archive+'/stale',rec(5,'stale')));
// Efficient ordinary updates: generation and changed leaf in the same PATCH,
// without retransmitting unrelated data. The rules still gate stale writes.
await ok('seed ordinary unrelated value through generation-checked sparse PATCH',write(data,{[k]:6,[other]:'keep'},user.idToken,'PATCH'));
await ok('sparse PATCH changes only targeted leaf',write(data,{[k]:7,[month]:'sparse'},user.idToken,'PATCH'));
assert.equal((await read(data)).value[other],'keep');
await denied('stale sparse PATCH rejects overwrite',write(data,{[k]:7,[month]:'stale'},user.idToken,'PATCH'));
await ok('sparse multi-path archive append',write(hh,{['data/'+k]:8,['data/'+month]:'sparse archive',['payroll_archive_v1/rev-sparse']:rec(8,'record sparse')},user.idToken,'PATCH'));
assert.equal((await read(data)).value[other],'keep');
assert.deepEqual((await read(archive+'/rev-sparse')).value,rec(8,'record sparse'));
await denied('stale sparse archive append rejects both changes',write(hh,{['data/'+k]:8,['data/'+month]:'stale archive',['payroll_archive_v1/rev-stale']:rec(8,'stale')},user.idToken,'PATCH'));
assert.equal((await read(archive+'/rev-stale')).value,null);
assert.equal((await read(data)).value[month],'sparse archive');
// Exercise the actual app's cloud and month transports, generated from
// reviewed source anchors. Test endpoints are restricted to the demo DB.
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'tk-epoch-leaves-'));
try{
 const base=process.env.TK_EPOCH_TEST_BASE||fileURLToPath(new URL('../../../',import.meta.url));
 const names=['cloud-read.mjs','cloud-save.mjs','month-cas.mjs'];
 const transformed=integrateEpochLeaves(...await Promise.all(names.map(n=>fs.readFile(path.join(base,n),'utf8'))),{modulePath:new URL('../epoch-leaf-transport.mjs',import.meta.url).href});
 await Promise.all(Object.entries(transformed).map(([name,source])=>fs.writeFile(path.join(dir,name+'.mjs'),source)));
 const {readCloudState}=await import(pathToFileURL(path.join(dir,'read.mjs')));
 const {saveCloudRecord}=await import(pathToFileURL(path.join(dir,'save.mjs')));
 const {readMonthCasState,putMonthCasState}=await import(pathToFileURL(path.join(dir,'month.mjs')));
 const leafUrl=(key,token)=>db+'/'+data+'/'+key+'.json?ns='+project+'-default-rtdb&auth='+encodeURIComponent(token);
 let active=true,patches=0;
 const actualRequest=async(url,opts)=>{
  assert.equal(new URL(url).origin,db);
  assert.equal(new URL(url).searchParams.get('ns'),project+'-default-rtdb');
  if(opts.method==='PATCH'){patches++;assert.equal(opts.headers['if-match'],undefined);}
  assert.equal(opts.headers['X-Firebase-AppCheck'],'synthetic-app-check');
  return fetch(url,{...opts,signal:AbortSignal.timeout(20000)});
 };
 const requireSession=()=>{if(!active)throw Error('session ended');return user.localId;};
 const deps={tkRequireReadSession:requireSession,isOffline:()=>false,getAuthTok:async()=>user.idToken,getAppCheckTok:async()=>'synthetic-app-check',tkCloudPathUrl:leafUrl,monthUrl:(m,t)=>leafUrl('tokuhara-month-'+m,t),request:actualRequest};
 const readState=key=>readCloudState(key,deps),readMonth=m=>readMonthCasState(m,deps);
 const baselines=new Map([[other,'keep']]),cache=[];
 const common={tkRequireReadSession:requireSession,tkWriteBaselineKey:v=>v,tkCloudBaselines:baselines,tkCloudGetState:readState,request:actualRequest,tokLocalCacheKey:v=>v,writeCache:(...args)=>cache.push(args)};
 const result=await saveCloudRecord(other,'general-save',{},common);
 assert.equal(result.fbOk,true);assert.equal(cache.length,1);assert.equal((await read(data)).value[other],'general-save');
 assert.equal((await read(data)).value[k],9);checks++;console.log('PASS integrated general guarded save, readback and cache');
 const monthState=await readMonth('2026-12');
 await putMonthCasState(monthState,'monthly-save',deps);
 assert.equal((await readMonth('2026-12')).raw,'monthly-save');checks++;console.log('PASS integrated month guarded write and readback');
 await assert.rejects(putMonthCasState(monthState,'stale-month',deps),err=>err.monthSaveOutcome==='failed');
 assert.equal((await readMonth('2026-12')).raw,'monthly-save');checks++;console.log('PASS integrated stale month rejected with definite conflict');
 const beforePatch=patches;active=false;
 await assert.rejects(putMonthCasState(await Promise.resolve(monthState),'invalid-session',deps));
 active=true;assert.equal(patches,beforePatch);checks++;console.log('PASS changed session prevents guarded write');
 const current=await read(data);
 await ok('admin removes epoch in synthetic test',admin(data,{[master]:'{}',[other]:'general-save'}));
 await assert.rejects(readState(other),/未初期化/);
 assert.equal(patches,beforePatch);checks++;console.log('PASS missing generation fails closed with no fallback');
 await ok('restore synthetic fixture only',admin(data,current.value));
}finally{await fs.rm(dir,{recursive:true,force:true});}
console.log('PASS '+checks+' Firebase emulator checks (Auth + actual Realtime Database Rules/REST; synthetic data only).');
