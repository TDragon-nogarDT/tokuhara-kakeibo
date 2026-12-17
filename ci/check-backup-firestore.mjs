// Transactional in-memory model of the Firestore SDK; not an emulator or live service.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {firestoreAuthStore,firestoreBackupLedger} from './backup-firestore.mjs';
import {createOneDriveAuthorization} from './onedrive-auth.mjs';
import {dailyBackupJob} from './backup-job.mjs';
import {manifest} from './backup-generation.mjs';
import {tkValidateBackupData as validate,tkRestoreDeepEqual as equal} from '../backup-integrity.mjs';
function fakeDb(){
 let records=new Map(),tail=Promise.resolve(),loseResponse=false;
 const get=(m,path)=>({exists:m.has(path),data:()=>structuredClone(m.get(path))});
 const db={
  doc:path=>({path,get:async()=>get(records,path)}),
  runTransaction(fn){
   const task=tail.then(async()=>{
    const next=new Map([...records].map(([k,v])=>[k,structuredClone(v)]));let wrote=false;
    const tx={
     get:async r=>{assert(!wrote,'all transaction reads before writes');return get(next,r.path)},
     set(r,value){wrote=true;next.set(r.path,structuredClone(value))},
     create(r,value){wrote=true;assert(!next.has(r.path),'document already exists');next.set(r.path,structuredClone(value))},
     delete(r){wrote=true;assert(r.path.includes('/pending_'));next.delete(r.path)}
    };
    const result=await fn(tx);records=next;
    if(loseResponse){loseResponse=false;throw Error('simulated lost commit response with private metadata')}
    return result;
   });tail=task.catch(()=>{});return task;
  },
  inspect:()=>structuredClone(records),
  loseNextResponse:()=>{loseResponse=true}
 };return db;
}
let t=Date.parse('2026-12-18T03:00:00.000Z');
const now=()=>t;
const authDb=fakeDb(),ledgerDb=fakeDb(),pendingKey=randomBytes(32),environment='staging';
const auth=firestoreAuthStore({db:authDb,environment,pendingKey,now});
const authTest=firestoreAuthStore({db:authDb,environment:'production',pendingKey,now});
const pending=createOneDriveAuthorization({clientId:'fixture',redirectUri:'https://synthetic.invalid/callback',now:t}).pending;
assert.equal(await auth.putPending('operator',pending),true);
assert.equal(await auth.putPending('operator',pending),false);
assert.equal(await auth.consumePending('wrong',pending.state),null);
assert.equal(await authTest.consumePending('operator',pending.state),null);
assert(!JSON.stringify([...authDb.inspect()]).includes(pending.verifier));
assert(!JSON.stringify([...authDb.inspect()]).includes(pending.state));
const consumes=await Promise.all([auth.consumePending('operator',pending.state),auth.consumePending('operator',pending.state)]);
assert.equal(consumes.filter(Boolean).length,1);assert.deepEqual(consumes.find(Boolean),pending);
const expiring=createOneDriveAuthorization({clientId:'fixture',redirectUri:'https://synthetic.invalid/callback',now:t}).pending;
await auth.putPending('operator',expiring);t+=600001;assert.equal(await auth.consumePending('operator',expiring.state),null);
const ciphertext=v=>({version:v,iv:randomBytes(12).toString('base64'),tag:randomBytes(16).toString('base64'),data:randomBytes(64).toString('base64')});
const v1=ciphertext(1),v2=ciphertext(2);
assert.equal(await auth.compareAndSwap(null,v1),true);
assert.equal(await auth.compareAndSwap(null,v1),false);
assert.deepEqual(await auth.read(),v1);
assert.equal(await authTest.read(),null);
assert.equal((await Promise.all([auth.compareAndSwap(1,v2),auth.compareAndSwap(1,ciphertext(2))])).filter(Boolean).length,1);
assert.equal((await auth.read()).version,2);
await assert.rejects(auth.compareAndSwap(2,{version:3,refresh_token:'raw-secret'}),/INVALID_TOKEN_RECORD/);
await assert.rejects(auth.compareAndSwap(2,ciphertext(5)),/INVALID_TOKEN_RECORD/);
authDb.loseNextResponse();await assert.rejects(auth.compareAndSwap(2,ciphertext(3)),/PRIVATE_TRANSACTION_FAILED/);
assert.equal((await auth.read()).version,3);
const ledger=firestoreBackupLedger({db:ledgerDb,environment,now});
const other=firestoreBackupLedger({db:ledgerDb,environment:'production',now});
assert.equal(await ledger.health(),'BACKUP_OVERDUE');
const data={'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),
 'tokuhara-month-2026-12-v2':JSON.stringify({variableExpenses:[]})};
const bytes=Buffer.from(JSON.stringify({households:{tokuhara_family_v1:{data}}}));
const keys=new Map(),files=new Map(),notices=[];
const deps={now,ledger,capture:async()=>({bytes,capturedAt:new Date(t).toISOString()}),validate,equal,
 wrapKey:async key=>{const id=randomBytes(32);keys.set(id.toString('hex'),Buffer.from(key));return id},
 unwrapKey:async id=>Buffer.from(keys.get(id.toString('hex'))),
 createOnly:async(id,archive)=>{assert(!files.has(id));files.set(id,Buffer.from(archive))},
 readExact:async id=>Buffer.from(files.get(id)),notify:async n=>notices.push(n)};
let runs=await Promise.all([dailyBackupJob(deps),dailyBackupJob(deps)]);
assert.deepEqual(runs.map(r=>r.status).sort(),['review','skipped']);assert.equal(files.size,1);
let doc=ledgerDb.inspect().get('backupControlV1_staging/day_2026-12-18');
assert.equal(doc.status,'review');assert.equal(await ledger.health(),'BACKUP_OVERDUE');
assert.equal(await ledger.approveInitialBaseline('2026-12-18',{ticket:doc.ticket,verifiedManifest:{...doc.manifest,sha256:'0'.repeat(64)}}),false);
// In production the operator independently re-reads/decrypts the candidate before approval.
assert.equal(await ledger.approveInitialBaseline('2026-12-18',{ticket:doc.ticket,verifiedManifest:doc.manifest}),true);
assert.equal(await ledger.approveInitialBaseline('2026-12-18',{ticket:doc.ticket,verifiedManifest:doc.manifest}),false);
assert.equal(await ledger.health(),'HEALTHY');assert.equal(await other.health(),'BACKUP_OVERDUE');
t+=86400000;assert.equal((await dailyBackupJob(deps)).status,'verified');assert.equal(files.size,2);
t+=86400000;
const c1=await ledger.claim('2026-12-20'),c2=await ledger.claim('2026-12-21');
const ticket={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',sha256:'a'.repeat(64)};
const t2={id:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',sha256:'b'.repeat(64)};
assert.equal(await ledger.recordTicket('2026-12-20',c1,ticket),true);
assert.equal(await ledger.recordTicket('2026-12-20',c1,t2),false);
assert.equal(await ledger.recordTicket('2026-12-21',c2,t2),true);
const m=manifest({schemaVersion:1,_version:2,_date:new Date(t).toISOString(),...data},validate);
assert.equal(await ledger.finish('2026-12-20',c1,{status:'verified',ticket:t2,manifest:m}),false);
assert.equal(await ledger.finish('2026-12-20',c1,{status:'verified',ticket,manifest:m}),true);
assert.equal(await ledger.finish('2026-12-21',c2,{status:'verified',ticket:t2,manifest:m}),false); // stale baseline
assert.equal(await ledger.finish('2026-12-20',c1,{status:'failed',ticket,code:'LEDGER_CONFLICT',phase:'commit'}),false); // never overwrite verified
assert.equal(await ledger.finish('2026-12-21',c2,{status:'failed',ticket:t2,code:'LEDGER_CONFLICT',phase:'commit'}),true);
assert.equal((await ledger.claim('2026-12-21')).status,'already-claimed');
const c3=await ledger.claim('2026-12-22');assert.equal(await ledger.recordTicket('2026-12-22',c3,t2),true);
t+=86400000;const m2=manifest({schemaVersion:1,_version:2,_date:new Date(t).toISOString(),...data},validate);
ledgerDb.loseNextResponse();
await assert.rejects(ledger.finish('2026-12-22',c3,{status:'verified',ticket:t2,manifest:m2}),/PRIVATE_TRANSACTION_FAILED/);
assert.equal(await ledger.finish('2026-12-22',c3,{status:'failed',ticket:t2,code:'LEDGER_CONFLICT',phase:'commit'}),false);
assert.equal(ledgerDb.inspect().get('backupControlV1_staging/day_2026-12-22').status,'verified');
pendingKey.fill(0);
console.log('PASS: Firestore-style atomic OAuth state, token CAS, daily claim, initial baseline approval, cross-day conflict and ambiguous commit protection');
// Whole staging composition: authentication -> token store -> job -> Graph -> ledger.
const {stagingBackupRuntime}=await import('./backup-staging-runtime.mjs');
const runtimeAuth=fakeDb(),runtimeLedger=fakeDb(),runtimePendingKey=randomBytes(32),runtimeTokenKey=randomBytes(32);
const archives=new Map(),runtimeNotices=[],runtimeKeys=new Map();let oauthCalls=0,activeAccess=null,uploadName=null;
const microsoft={clientId:'synthetic-client',clientSecret:'synthetic-client-secret',redirectUri:'https://synthetic.invalid/callback',
 expectedDriveId:'synthetic-drive',expectedRootId:'synthetic-root'};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
const request=async (url,opt)=>{
 if(url==='https://login.microsoftonline.com/consumers/oauth2/v2.0/token'){
  const fields=new URLSearchParams(opt.body);assert.equal(fields.get('client_secret'),microsoft.clientSecret);
  if(oauthCalls===0){assert.equal(fields.get('grant_type'),'authorization_code');assert.equal(fields.get('code'),'fixture-code')}
  else{assert.equal(fields.get('grant_type'),'refresh_token');assert.equal(fields.get('refresh_token'),'fixture-refresh-'+oauthCalls)}
  oauthCalls++;activeAccess='fixture-access-'+oauthCalls;
  return response({token_type:'Bearer',expires_in:3600,scope:'Files.ReadWrite.AppFolder',access_token:activeAccess,refresh_token:'fixture-refresh-'+oauthCalls});
 }
 if(url.startsWith('https://graph.microsoft.com/v1.0/')){
  assert.equal(opt.headers.Authorization,'Bearer '+activeAccess);
  if(url.includes('/special/approot'))return response({id:microsoft.expectedRootId,folder:{},parentReference:{driveId:microsoft.expectedDriveId}});
  assert(url.includes('/drives/synthetic-drive/items/synthetic-root:/'));
  if(url.endsWith('/createUploadSession')){
   uploadName=JSON.parse(opt.body).item.name;
   assert.equal(JSON.parse(opt.body).item['@microsoft.graph.conflictBehavior'],'fail');
   return response({uploadUrl:'https://fixture.up.1drv.com/synthetic'});
  }
  assert(url.endsWith('/content'));const fileName=new URL(url).pathname.split(':/')[1].split(':')[0];
  assert(archives.has(fileName));return new Response(null,{status:302,headers:{Location:'https://fixture.files.1drv.com/'+fileName}});
 }
 assert(!opt.headers?.Authorization);
 if(url==='https://fixture.up.1drv.com/synthetic'){
  assert.equal(opt.method,'PUT');assert(!archives.has(uploadName));archives.set(uploadName,Buffer.from(opt.body));
  return response({id:'fixture-file',name:uploadName,size:opt.body.length,parentReference:{id:microsoft.expectedRootId,driveId:microsoft.expectedDriveId}},201);
 }
 if(url.startsWith('https://fixture.files.1drv.com/'))return new Response(archives.get(url.split('/').at(-1)),{status:200});
 assert.fail('unexpected URL');
};
const runtimeConfig={environment:'staging',authDb:runtimeAuth,ledgerDb:runtimeLedger,pendingKey:runtimePendingKey,tokenKey:runtimeTokenKey,
 microsoft,request,now,capture:async()=>({bytes,capturedAt:new Date(t).toISOString()}),
 wrapKey:async key=>{const id=randomBytes(32);runtimeKeys.set(id.toString('hex'),Buffer.from(key));return id},
 unwrapKey:async id=>Buffer.from(runtimeKeys.get(id.toString('hex'))),notify:async n=>runtimeNotices.push(n)};
assert.throws(()=>stagingBackupRuntime({...runtimeConfig,environment:'production'}),/STAGING_ONLY/);
assert.throws(()=>stagingBackupRuntime({...runtimeConfig,ledgerDb:runtimeAuth}),/SEPARATE_DB_HANDLES_REQUIRED/);
const runtime=stagingBackupRuntime(runtimeConfig);
const {url}=await runtime.beginAuthorization('fixture-operator'),state=new URL(url).searchParams.get('state');
assert.deepEqual(await runtime.completeAuthorization({code:'fixture-code',state,operatorSession:'fixture-operator'}),{status:'connected'});
const run=await runtime.runDaily();assert.equal(run.status,'review',JSON.stringify(run));
assert.equal((await runtime.runDaily()).status,'skipped');
assert.equal(archives.size,1);assert.equal(oauthCalls,2);assert.equal(runtimeNotices.length,1);
assert(!JSON.stringify([...runtimeAuth.inspect()]).includes('fixture-refresh'));
assert(![...archives.values()][0].includes(Buffer.from('tokuhara-month')));
assert.equal(await runtime.health(),'BACKUP_OVERDUE');
runtimePendingKey.fill(0);runtimeTokenKey.fill(0);
console.log('PASS: full staging-only composition from mocked OAuth through encrypted OneDrive backup and durable review');
