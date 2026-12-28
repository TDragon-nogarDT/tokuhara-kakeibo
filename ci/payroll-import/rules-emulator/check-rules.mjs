// Integration test ONLY. The project and endpoints are deliberately hard-coded
// to a demo namespace and loopback. Never use a real UID, token or backup.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {integrateEpochLeaves} from '../integrate-epoch-leaves.mjs';
import {integrateEpochRoots,integrateEpochNativeBackup} from '../integrate-epoch-roots.mjs';
import {integrateBackupTransport,integrateBackupIntegrity} from '../integrate-annual-backup.mjs';
import {createDetail,detailDraft} from '../payroll-details.mjs';
import {monthlyDetailStatus} from '../monthly-detail-ledger.mjs';
import {HISTORY_ANCHORS} from '../history-anchors.mjs';
import {planGuardedRules,planFreshEpoch} from '../guarded-migration.mjs';
import {planGuardedRecovery,verifyRecoveryPlan,verifyRecoveredSnapshot} from '../guarded-recovery.mjs';
import {emptyAnnual,updateAnnual,formSlip,amounts} from '../annual-core.mjs';
import {readAnnualLedger,planAnnualAppend} from '../annual-revision-ledger.mjs';
import {WRITE_EPOCH as k, prepareEpochWrite} from '../write-epoch-prototype.mjs';
const project = 'demo-tk-write-boundary';
const db = 'http://127.0.0.1:19000';
const auth = 'http://127.0.0.1:19099';
const hh = 'households/tokuhara_family_v1';
const data = hh+'/data';
const archive = hh+'/payroll_archive_v1';
const index=hh+'/'+HISTORY_ANCHORS;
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
// Generate exactly the planned production/staging rule shape from the
// synthetic legacy rule. The archive below is an independent test prototype.
const candidate=planGuardedRules(baseRules);
candidate.households.tokuhara_family_v1.payroll_archive_v1={'.read':allowed,'$entry':{
  '.write':archiveWrite,
  generation:{'.validate':'newData.isNumber()'},
  payload:{'.validate':"newData.isString() && newData.val().length > 0"},
  '$other':{'.validate':false}
 }};
assert.deepEqual(planFreshEpoch({data:{[master]:'{}'}}),{path:data+'/'+k,value:0});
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
 const integrated=(await fs.readFile(path.join(base,names[0]),'utf8')).includes('from "./payroll-feature.mjs"');
 const moduleURL=(actual,generated)=>pathToFileURL(integrated?path.join(base,actual):path.join(dir,generated));
 if(!integrated){
 const transformed=integrateEpochLeaves(...await Promise.all(names.map(n=>fs.readFile(path.join(base,n),'utf8'))),{modulePath:new URL('../epoch-leaf-transport.mjs',import.meta.url).href});
 await Promise.all(Object.entries(transformed).map(([name,source])=>fs.writeFile(path.join(dir,name+'.mjs'),source)));
 }
 const {readCloudState}=await import(moduleURL('cloud-read.mjs','read.mjs'));
 const {saveCloudRecord}=await import(moduleURL('cloud-save.mjs','save.mjs'));
 const {readMonthCasState,putMonthCasState}=await import(moduleURL('month-cas.mjs','month.mjs'));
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
 // Root paths: use the actual release transform (annual-aware validation),
 // then the guard, with the same real demo Firebase REST engine.
 if(!integrated){
 const annualBase=new URL('../',import.meta.url);
 const resolvePayrollImports=(src)=>src.replace(/from ["'](?:\.\/payroll-import\/|\.\/)(annual-backup|payroll-details|monthly-detail-ledger)\.mjs["']/g,(_,name)=>'from '+JSON.stringify(new URL(name+'.mjs',annualBase).href));
 const modules=integrateEpochRoots(
  await fs.readFile(new URL('../monthly-detail-transport.mjs',import.meta.url),'utf8'),
  integrateBackupTransport(await fs.readFile(path.join(base,'backup-transport.mjs'),'utf8')),
  {modulePath:new URL('../write-epoch-prototype.mjs',import.meta.url).href,anchorPath:new URL('../history-anchors.mjs',import.meta.url).href});
 await Promise.all(Object.entries(modules).map(([n,src])=>fs.writeFile(path.join(dir,n+'.mjs'),resolvePayrollImports(src))));
 await fs.writeFile(path.join(dir,'integrity.mjs'),resolvePayrollImports(integrateBackupIntegrity(await fs.readFile(path.join(base,'backup-integrity.mjs'),'utf8'))));
 await fs.writeFile(path.join(dir,'native.mjs'),integrateEpochNativeBackup(await fs.readFile(path.join(base,'ci/backup-generation.mjs'),'utf8')));
 }
 const {nativeHousehold}=await import(moduleURL('ci/backup-generation.mjs','native.mjs'));
 const {tkValidateBackupData:validate,tkRestoreDeepEqual:equal}=await import(moduleURL('backup-integrity.mjs','integrity.mjs'));
 const {loadMonthlyDetailGuard,saveMonthlyDetail}=await import(moduleURL('payroll-feature.mjs','monthly.mjs'));
 const {exportBackupSnapshot,prepareRestoreBackup,restoreBackupAtomically}=await import(moduleURL('backup-transport.mjs','backup.mjs'));
 const p='personal_2026-12_tocchan',mk='tokuhara-month-2026-12-v2',lock='tokuhara-locked-v1';
 const basic={income:100000,grossIncome:120000,expenses:[]};
 const fixture2={[k]:20,[master]:JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),[mk]:'{"variableExpenses":[]}',[lock]:'[]',[p]:JSON.stringify(basic),_diagnostic_ping_v1:'live-probe'};
 await ok('seed valid synthetic root for integration',admin(data,fixture2));
 let rootPuts=0,race=false,lost=false;
 const rootRequest=async(url,opts)=>{
  if(opts.method==='PUT'||opts.method==='PATCH'){
   rootPuts++;if(opts.method==='PUT')assert(opts.headers['if-match']);else assert.equal(opts.headers['if-match'],undefined);
   if(race){race=false;const now=(await read(data)).value;await ok('concurrent synthetic month lock',write(data,{[k]:now[k]+1,[lock]:'["2026-12"]'},user.idToken,'PATCH'));}
   const res=await actualRequest(url,opts);if(lost){lost=false;throw Error('lost acknowledgement');}return res;
  }
  return actualRequest(url,opts);
 };
 const rootUrl=t=>db+'/'+data+'.json?ns='+project+'-default-rtdb&auth='+encodeURIComponent(t);
 const rootDeps={...deps,rootUrl,request:rootRequest,tkValidateBackupData:validate};
 const detailsDeps={...rootDeps,allowed:()=>true,requireSession:requireSession,validateRoot:validate,deepEqual:equal,beforePut(){}};
 const scope={month:'2026-12',person:'tocchan',uid:user.localId};
 const getGuard=()=>loadMonthlyDetailGuard(scope,detailsDeps);
 const detail=createDetail({...detailDraft(null),incomeTax:'5000'},'salary',scope.month,basic,'2026-12-23T03:00:00.000Z');
 const next={...basic,payrollDetailsV1:{salary:detail,bonus:null}};
 let guard=await getGuard();
 const saved=await saveMonthlyDetail({...scope,...guard,next},detailsDeps);
 assert.equal(saved.fbOk,true);
 let live=(await read(data)).value;
 assert.equal(live[k],21);assert.equal(live[mk],fixture2[mk]);
 assert.equal((await monthlyDetailStatus(live,scope.month,scope.person)).states.salary,'recorded');
 checks++;console.log('PASS guarded monthly detail and history atomic root readback');
 const snapshot=await exportBackupSnapshot({},rootDeps);
 assert(!Object.hasOwn(snapshot,k));assert(!Object.hasOwn(snapshot,'_diagnostic_ping_v1'));
 const historyIndex=(await read(index)).value;
 const native=nativeHousehold(Buffer.from(JSON.stringify({households:{tokuhara_family_v1:{data:live,[HISTORY_ANCHORS]:historyIndex}}})),{capturedAt:'2026-12-24T06:00:00.000Z',validate});
 assert(!Object.hasOwn(native,k));assert(!Object.hasOwn(native,'_diagnostic_ping_v1'));
 checks++;console.log('PASS browser and native backup exclude operation metadata');
 let pre=null,clears=0;
 const incoming={...snapshot,[mk]:'{"variableExpenses":[{"fixture":true}]}',[k]:9999,_diagnostic_ping_v1:'tamper'};
 const plan=await prepareRestoreBackup(incoming,rootDeps);
 const restoreDeps={...rootDeps,tkPrepareRestoreBackup:b=>prepareRestoreBackup(b,{...rootDeps,expectedAnnualPreview:plan.annualReview.token}),tkRestoreDeepEqual:equal,writePreRestoreBackup:s=>{pre=JSON.parse(s);},tkCloudBaselines:new Map(),clearCache:()=>clears++};
 await restoreBackupAtomically(incoming,restoreDeps);
 live=(await read(data)).value;
 assert.equal(live[k],22);assert.equal(live[mk],incoming[mk]);assert.equal(live._diagnostic_ping_v1,'live-probe');assert(!Object.hasOwn(pre,k));assert(!Object.hasOwn(pre,'_diagnostic_ping_v1'));assert.equal(clears,1);
 checks++;console.log('PASS guarded restore ignores incoming generation, increments live generation, readback and pre-restore metadata exclusion');
 const noChangePuts=rootPuts;await restoreBackupAtomically(incoming,restoreDeps);assert.equal(rootPuts,noChangePuts);checks++;console.log('PASS unchanged restore no generation increment');
 guard=await getGuard();race=true;
 const revised={...JSON.parse(live[p]),income:101000,payrollDetailsV1:{salary:null,bonus:null}};
 await assert.rejects(saveMonthlyDetail({...scope,...guard,next:revised},detailsDeps),/別端末|確認できません/);
 live=(await read(data)).value;assert.equal(live[k],23);assert.equal(live[p],saved.value);assert.equal(live[lock],'["2026-12"]');
 await assert.rejects(saveMonthlyDetail({...scope,...guard,next:revised},detailsDeps),/締め済み/);
 checks++;console.log('PASS concurrent close blocks guarded monthly detail and no retry');
 const beforeRestore=await prepareRestoreBackup({...snapshot,[lock]:'[]'},rootDeps);
 const beforeLost=rootPuts;lost=true;
 await assert.rejects(restoreBackupAtomically({...snapshot,[lock]:'[]'},{...restoreDeps,tkPrepareRestoreBackup:b=>prepareRestoreBackup(b,{...rootDeps,expectedAnnualPreview:beforeRestore.annualReview.token})}),/中断/);
 assert.equal(rootPuts,beforeLost+1);assert.equal((await read(data)).value[k],24);
 checks++;console.log('PASS lost root acknowledgement never retries');

 // Actual annual append uses the existing leaf save operation, redirected to
 // one household PATCH containing the new revision + new immutable digest.
 const annualYear=2026,annualPerson='tocchan',now='2026-12-24T01:00:00.000Z';
 const first=updateAnnual(emptyAnnual(annualYear,annualPerson),{type:'upsert',slip:formSlip({...Object.fromEntries(amounts.map(n=>[n,''])),payment:'6000000',payerLabel:'架空勤務先',adjustmentStatus:'unknown',overlap:'independent'},{id:'00000000-0000-4000-8000-000000000001',now})},now);
 const annual=planAnnualAppend(await readAnnualLedger((await read(data)).value,annualYear,annualPerson),first,annualYear,annualPerson);
 baselines.set(annual.key,null);
 await saveCloudRecord(annual.key,annual.raw,{},common);
 live=(await read(data)).value;assert.equal(live[k],25);assert.equal(live[annual.key],annual.raw);
 const anchor=(await read(index+'/'+annual.key)).value;
 assert.equal(anchor.generation,25);assert.match(anchor.digest,/^[a-f0-9]{64}$/);
 assert.deepEqual(Object.keys(anchor).sort(),['digest','generation']);assert.equal(JSON.stringify(anchor).includes('6000000'),false);
 await exportBackupSnapshot({},rootDeps);
 checks++;console.log('PASS annual leaf and immutable checksum atomic append, verified export');
 await denied('immutable digest overwrite',write(index+'/'+annual.key,{...anchor,digest:'a'.repeat(64)}));
 await denied('immutable digest delete',write(index+'/'+annual.key,undefined,user.idToken,'DELETE'));
 await denied('immutable index delete',write(index,undefined,user.idToken,'DELETE'));
 await denied('unrelated UID digest read',read(index,stranger.idToken));
 await denied('unauthenticated digest read',request(index));
 const beforeExisting=patches;await assert.rejects(saveCloudRecord(annual.key,annual.raw,{},common));
 assert.equal(patches,beforeExisting);
 checks++;console.log('PASS existing annual history cannot be individually overwritten by guarded client');
 // Backup adding new history must write matching anchors in the same commit.
 const second=updateAnnual(first,{type:'coverage',coverage:'all'},now);
 const append=planAnnualAppend(await readAnnualLedger(live,annualYear,annualPerson),second,annualYear,annualPerson);
 const exportNow=await exportBackupSnapshot({},rootDeps);
 const addBackup={...exportNow,[append.key]:append.raw};
 const addPlan=await prepareRestoreBackup(addBackup,rootDeps);
 await restoreBackupAtomically(addBackup,{...restoreDeps,tkPrepareRestoreBackup:b=>prepareRestoreBackup(b,{...rootDeps,expectedAnnualPreview:addPlan.annualReview.token})});
 live=(await read(data)).value;assert.equal(live[k],26);assert.equal((await read(index+'/'+append.key)).value.generation,26);
 await exportBackupSnapshot({},rootDeps);
 checks++;console.log('PASS restore appends new history and matching digest atomically');
 // The generation barrier alone cannot stop a permitted client deliberately
 // removing the latest data revision. The immutable index must detect it.
 const trusted=(await read(hh,'owner')).value;
 await ok('simulate authorized history deletion',write(data,{[k]:27,[append.key]:null},user.idToken,'PATCH'));
 await assert.rejects(exportBackupSnapshot({},rootDeps),/欠落/);
 await assert.rejects(getGuard(),/欠落/);
 await assert.rejects(prepareRestoreBackup(addBackup,rootDeps),/欠落/);
 assert.deepEqual((await read(index+'/'+append.key)).value.generation,26);
 checks++;console.log('PASS terminal history deletion detected; no silent truncation or restoration');
 // Admin-only, sparse repair of the exact anchored revision. The emulator
 // has no other writers; production requires a separately enforced freeze.
 const repair=async()=>{
  const broken=(await read(hh,'owner')).value;
  const plan=await planGuardedRecovery(broken,trusted);
  assert.deepEqual(Object.keys(plan.patch).sort(),['data/'+k,'data/'+append.key].sort());
  const patch=await verifyRecoveryPlan((await read(hh,'owner')).value,trusted,plan);
  await ok('admin sparse recovery synthetic only',write(hh,patch,'owner','PATCH'));
  await verifyRecoveredSnapshot((await read(hh,'owner')).value,plan);
  await exportBackupSnapshot({},rootDeps);
 };
 await repair();assert.equal((await read(data)).value[k],28);
 checks++;console.log('PASS exact trusted-anchor sparse recovery after deletion');
 const altered=JSON.stringify({...JSON.parse(append.raw),record:{...JSON.parse(append.raw).record,coverage:'partial'}});
 await ok('simulate authorized history rewrite',write(data,{[k]:29,[append.key]:altered},user.idToken,'PATCH'));
 await assert.rejects(exportBackupSnapshot({},rootDeps),/照合値/);
 checks++;console.log('PASS terminal history rewrite detected');
 await repair();assert.equal((await read(data)).value[k],30);
 checks++;console.log('PASS exact trusted-anchor sparse recovery after rewrite');
 const missing={...(await read(data)).value};delete missing[k];await ok('remove synthetic root generation',admin(data,missing));
 const beforeMissing=rootPuts;
 await assert.rejects(getGuard(),/未初期化/);
 await assert.rejects(prepareRestoreBackup(snapshot,rootDeps),/未初期化/);
 assert.equal(rootPuts,beforeMissing);
 checks++;console.log('PASS uninitialized guarded root prevents monthly and restore writes');

}finally{await fs.rm(dir,{recursive:true,force:true});}
console.log('PASS '+checks+' Firebase emulator checks (Auth + actual Realtime Database Rules/REST; synthetic data only).');

// Independent observed production rule shape, evaluated only in the demo
// emulator. Test two members and a nonmember, including membership revocation.
const {productionLegacyRuleFixture,planProductionGuardedRules}=await import('../guarded-migration.mjs');
const partner=await signUp('partner@example.invalid');
const members='householdMembers/tokuhara_family_v1';
await authorize(productionLegacyRuleFixture());
await ok('seed synthetic member roster',admin(members,{[user.localId]:true,[partner.localId]:true}));
await ok('seed fresh synthetic household',admin(hh,{data:{[master]:'{}',[month]:'before'}}));
await ok('production legacy household read',read(hh,partner.idToken));
await ok('production legacy member write',write(data+'/'+month,'legacy',partner.idToken));
await denied('production legacy nonmember read',read(hh,stranger.idToken));
await authorize(planProductionGuardedRules(productionLegacyRuleFixture()));
await ok('production member reads own roster flag',read(members+'/'+partner.localId,partner.idToken));
await denied('production member cannot read another roster entry',read(members+'/'+user.localId,partner.idToken));
await denied('production nonmember cannot grant membership',write(members+'/'+stranger.localId,true,stranger.idToken));
await denied('production member cannot grant membership',write(members+'/'+stranger.localId,true,partner.idToken));
await denied('production uninitialized write fails closed',write(data,{[master]:'{}',[k]:1},partner.idToken));
await ok('initialize production-shaped synthetic epoch',admin(data,{[master]:'{}',[month]:'legacy',[k]:0}));
await denied('production old leaf write rejected',write(data+'/'+month,'obsolete'));
await denied('production old whole household write rejected',write(hh,{data:{[master]:'{}',[k]:0}}));
await denied('production whole household deletion rejected',write(hh,undefined,user.idToken,'DELETE'));
await denied('production member cannot write unrelated sibling',write(hh+'/unexpected','blocked'));
await denied('production unauthenticated read rejected',request(hh));
await denied('production nonmember read rejected',read(data,stranger.idToken));
await denied('production nonmember write rejected',write(data,{[k]:1,[month]:'intruder'},stranger.idToken,'PATCH'));
await ok('production both members retain household reads',read(hh));
await ok('production partner retains household read',read(hh,partner.idToken));
await ok('production member guarded patch',write(data,{[k]:1,[month]:'new'},partner.idToken,'PATCH'));
const productionKey='tokuhara-payroll-annual-ledger-2026-tocchan-r000001-v1';
const productionDigest='a'.repeat(64);
await ok('production member atomic anchor append',write(hh,{['data/'+k]:2,['data/'+productionKey]:'{}',[HISTORY_ANCHORS+'/'+productionKey]:{generation:2,digest:productionDigest}},user.idToken,'PATCH'));
assert.equal((await read(data)).value[k],2);
assert.equal((await read(index+'/'+productionKey,partner.idToken)).value.digest,productionDigest);
await denied('production index overwrite rejected',write(index+'/'+productionKey,{generation:2,digest:'b'.repeat(64)},partner.idToken));
await denied('production index deletion rejected',write(index,undefined,partner.idToken,'DELETE'));
await denied('production nonmember index read rejected',read(index,stranger.idToken));
await ok('remove synthetic partner membership',admin(members+'/'+partner.localId,null));
await denied('production revoked member read rejected',read(hh,partner.idToken));
await denied('production revoked member write rejected',write(data,{[k]:3,[month]:'revoked'},partner.idToken,'PATCH'));
await ok('remaining member retains read',read(hh));
await ok('remaining member retains guarded write',write(data,{[k]:3,[month]:'final'},user.idToken,'PATCH'));
console.log('PASS '+checks+' total emulator checks including production membership policy (synthetic only).');

// RC22: real shipped sparse current-month close, using only the demo emulator.
// Verify the guard atomically rejects both the snapshots and lock on a race.
{
 const {readCloudState}=await import('../../../cloud-read.mjs');
 const {saveCurrentMonthClose}=await import('../../../cloud-save.mjs');
 const {syntheticAcceptance}=await import('../../synthetic-acceptance.mjs');
 const f=syntheticAcceptance(),m=f.month,masterKey='tokuhara-master-v2',jointKey='tokuhara-month-'+m+'-v2',aKey='personal_'+m+'_tocchan',bKey='personal_'+m+'_sae',lockKey='tokuhara-locked-v1';
 const fixture={...f.data,[k]:10,[other]:'unchanged'};
 await ok('RC22 seed disposable production-shaped fixture',admin(data,fixture));
 const expected=Object.fromEntries([masterKey,jointKey,aKey,bKey,lockKey].map(key=>[key,fixture[key]]));
 const uid=user.localId,requireSession=expectedUid=>{if(expectedUid!==undefined)assert.equal(expectedUid,uid);return uid};
 const state=key=>readCloudState(key,{
  tkRequireReadSession:requireSession,isOffline:()=>false,getAuthTok:async()=>user.idToken,getAppCheckTok:async()=>'emulator-only',
  tkCloudPathUrl:(key,token)=>db+'/'+data+'/'+key+'.json?ns='+project+'-default-rtdb&auth='+encodeURIComponent(token),
  request:(url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(20000)})
 });
 const args={month:m,expected,uid,checkContext:()=>{},currentMonth:()=>m};
 const deps={tkRequireReadSession:requireSession,tkCloudGetState:state,request:async(url,options)=>{
  assert.equal(new URL(url).pathname,'/'+data+'.json');assert.equal(options.method,'PATCH');
  await ok('RC22 concurrent unrelated update before atomic close',write(data,{[k]:11,[other]:'concurrent'},user.idToken,'PATCH'));
  return fetch(url,{...options,signal:AbortSignal.timeout(20000)});
 }};
 await assert.rejects(saveCurrentMonthClose(args,deps),/HTTP 403|HTTP 401/);
 let actual=(await read(data)).value;
 for(const key of [masterKey,jointKey,aKey,bKey,lockKey])assert.equal(actual[key],fixture[key],key+' must remain unchanged on race');
 assert.equal(actual[other],'concurrent');assert.equal(actual[k],11);
 console.log('PASS RC22 stale epoch rejects all month-close changes together');checks++;
 const changes=await saveCurrentMonthClose(args,{...deps,request:(url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(20000)})});
 actual=(await read(data)).value;
 assert.equal(actual[k],12);
 for(const [key,value] of Object.entries(fixture))if(![k,other].includes(key))assert.equal(actual[key],changes[key]??value,key+' only planned changes allowed');
 assert.equal(actual[other],'concurrent');assert.equal(JSON.parse(actual[jointKey])._masterSnapshot.fixedExpenses[0].total,10000);
 assert.equal(JSON.parse(actual[aKey])._recurringSnapshot[0].total,1000);
 assert.deepEqual(JSON.parse(actual[bKey])._recurringSnapshot,[]);
 assert.deepEqual(JSON.parse(actual[lockKey]),[m]);
 console.log('PASS RC22 actual Firebase rules atomically commit snapshots and lock; unrelated data unchanged');checks++;
}
