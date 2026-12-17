// Mock HTTP protocol only: no real Google API, network or account.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {cloudRunToken,firestoreRest,kmsBackupKey,crc32c} from '../backup-cloud/google-rest.mjs';
import {preflight} from '../backup-cloud/preflight.mjs';
import {firestoreBackupLedger} from './backup-firestore.mjs';
const project='tk-backup-staging-test',serviceAccount='backup-runner@'+project+'.iam.gserviceaccount.com';
const authDatabase='backup-auth-staging',ledgerDatabase='backup-ledger-staging';
const keyName='projects/'+project+'/locations/asia-northeast1/keyRings/backup-staging/cryptoKeys/archive-staging';
const env={BACKUP_MODE:'staging-synthetic-preflight',BACKUP_PREFLIGHT_APPROVED:'YES',BACKUP_PROJECT_ID:project,
 BACKUP_SERVICE_ACCOUNT:serviceAccount,BACKUP_AUTH_DATABASE:authDatabase,BACKUP_LEDGER_DATABASE:ledgerDatabase,BACKUP_KMS_KEY:keyName};
let mode='ok',calls=[],transactions=0,commits=0,rollbacks=0,metadataTokens=0;
const docs=new Map(),keys=new Map(),transactionDb=new Map();
const response=(v,status=200,headers={})=>new Response(JSON.stringify(v),{status,headers});
const metadata=v=>new Response(v,{headers:{'Metadata-Flavor':'Google'}});
async function request(url,opt){
 calls.push(url);assert.equal(opt.redirect,'error');
 if(url.startsWith('http://metadata.google.internal/')){
  assert.equal(opt.headers['Metadata-Flavor'],'Google');assert(!opt.headers.Authorization);
  if(url.endsWith('/project-id'))return metadata(mode==='wrong-project'?'different-project':project);
  if(url.endsWith('/email'))return metadata(mode==='wrong-account'?'wrong@example.invalid':serviceAccount);
  assert(url.endsWith('/token'));metadataTokens++;
  return response({access_token:'synthetic-google-token',token_type:'Bearer',expires_in:3600},200,{'Metadata-Flavor':'Google'});
 }
 assert.equal(opt.headers.Authorization,'Bearer synthetic-google-token');
 const body=opt.body?JSON.parse(opt.body):null;
 if(url.startsWith('https://cloudkms.googleapis.com/v1/')){
  assert(url.startsWith('https://cloudkms.googleapis.com/v1/'+keyName+':'));
  assert.equal(String(crc32c(Buffer.from(body.additionalAuthenticatedData,'base64'))),body.additionalAuthenticatedDataCrc32c);
  if(url.endsWith(':encrypt')){
   const p=Buffer.from(body.plaintext,'base64');assert.equal(String(crc32c(p)),body.plaintextCrc32c);
   const c=randomBytes(64);keys.set(c.toString('base64'),p);
   return response({name:keyName+'/cryptoKeyVersions/1',ciphertext:c.toString('base64'),ciphertextCrc32c:String(crc32c(c)),
    verifiedPlaintextCrc32c:mode!=='bad-checksum',verifiedAdditionalAuthenticatedDataCrc32c:true});
  }
  assert(url.endsWith(':decrypt'));assert.equal(String(crc32c(Buffer.from(body.ciphertext,'base64'))),body.ciphertextCrc32c);
  const p=keys.get(body.ciphertext);return response({plaintext:p.toString('base64'),plaintextCrc32c:mode==='bad-decrypt'?'0':String(crc32c(p))});
 }
 assert(url.startsWith('https://firestore.googleapis.com/v1/'));
 const path=new URL(url).pathname.slice(4);
 if(path.endsWith(':beginTransaction')){
  assert.deepEqual(body,{options:{readWrite:{}}});const tx=Buffer.from('tx'+(++transactions)).toString('base64');
  transactionDb.set(tx,path.split(':')[0]);return response({transaction:tx})
 }
 if(path.endsWith(':rollback')){
  rollbacks++;assert(transactionDb.has(body.transaction));transactionDb.delete(body.transaction);return response({});
 }
 if(path.endsWith(':commit')){
  commits++;const base=transactionDb.get(body.transaction);assert(base);transactionDb.delete(body.transaction);
  for(const write of body.writes){
   const name=write.update?.name??write.delete;assert(name.startsWith(base+'/'));
   assert.equal(docs.has(name),write.currentDocument.exists);
   if(write.delete)docs.delete(name);else docs.set(name,structuredClone(write.update));
  }
  if(mode==='lost-commit')throw Error('transport ended with private body');
  return response({writeResults:body.writes.map(()=>({})),commitTime:'2026-12-18T00:00:00Z'});
 }
 const tx=new URL(url).searchParams.get('transaction');if(tx)assert(path.startsWith(transactionDb.get(tx)+'/'));
 return docs.has(path)?response(docs.get(path)):response({},404);
}
assert.equal(crc32c(Buffer.from('123456789')),0xe3069283);
await assert.rejects(preflight({env:{...env,BACKUP_PREFLIGHT_APPROVED:'NO'},request}),/PREFLIGHT_NOT_APPROVED/);
await assert.rejects(preflight({env:{...env,BACKUP_PROJECT_ID:'tokuhara-kakeibo-staging'},request}),/INVALID_STAGING_IDENTITY/);
await assert.rejects(preflight({env:{...env,BACKUP_LEDGER_DATABASE:authDatabase},request}),/SEPARATE_DATABASES_REQUIRED/);
assert.equal(calls.length,0);
for(const m of ['wrong-project','wrong-account']){
 mode=m;await assert.rejects(preflight({env,request}),/GOOGLE_IDENTITY_MISMATCH/);assert.equal(metadataTokens,0);assert.equal(commits,0)
}
mode='ok';assert.deepEqual(await preflight({env,request}),{status:'passed',mode:'staging-synthetic-preflight'});
assert.equal(docs.size,2);assert.equal(metadataTokens,1);assert.equal(commits,2);
const getToken=cloudRunToken({project,serviceAccount,request});
const db=firestoreRest({project,database:ledgerDatabase,request,getToken});
const ledger=firestoreBackupLedger({db,environment:'staging',now:()=>Date.parse('2026-12-18T00:00:00Z')});
assert.equal((await ledger.claim('2026-12-18')).status,'claimed');
assert.equal((await ledger.claim('2026-12-18')).status,'already-claimed');assert(rollbacks>0);
assert.throws(()=>db.doc('other/path'),/INVALID_DOCUMENT_PATH/);
await assert.rejects(db.runTransaction(async tx=>{const r=db.doc('backupControlV1_staging/latestVerified');await tx.get(r);tx.delete(r)}),/DOCUMENT_DELETE_FORBIDDEN/);
const before=commits;mode='lost-commit';
await assert.rejects(ledger.claim('2026-12-19'),/PRIVATE_TRANSACTION_FAILED/);
assert.equal(commits,before+1);
mode='ok';assert.equal((await ledger.claim('2026-12-19')).status,'already-claimed');assert.equal(commits,before+1);
const kms=kmsBackupKey({project,keyName,request,getToken});
const p=randomBytes(32);mode='bad-checksum';await assert.rejects(kms.wrapKey(p),/KMS_INTEGRITY_FAILED/);
mode='ok';const wrapped=await kms.wrapKey(p);mode='bad-decrypt';await assert.rejects(kms.unwrapKey(wrapped),/KMS_INTEGRITY_FAILED/);
mode='ok';assert.deepEqual(await kms.unwrapKey(wrapped),p);p.fill(0);
assert(calls.every(x=>x.startsWith('http://metadata.google.internal/')||x.startsWith('https://firestore.googleapis.com/')||x.startsWith('https://cloudkms.googleapis.com/')));
console.log('PASS: Cloud Run identity pin, Firestore REST transactions, no ambiguous commit retry, KMS CRC32C and synthetic preflight');
