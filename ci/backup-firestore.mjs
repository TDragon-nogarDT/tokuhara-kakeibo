// Server-only Firestore adapter; requires injected Admin/Google Cloud SDK instances.
// Firestore server SDK bypasses Security Rules: use isolated databases and IAM; never expose this module to the browser.
import {randomUUID,randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {backupHealth,assess} from './backup-generation.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code)};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const iso=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const slotOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&iso(s+'T00:00:00.000Z');
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const exact=(x,keys)=>object(x)&&Object.keys(x).sort().join(',')===keys.slice().sort().join(',');
const ticketOk=x=>exact(x,['id','sha256'])&&uuid(x.id)&&digest(x.sha256);
const b64=(s,bytes,max=65536)=>typeof s==='string'&&s.length>0&&s.length<=Math.ceil(max/3)*4&&
 /^[A-Za-z0-9+/]+={0,2}$/.test(s)&&Buffer.from(s,'base64').toString('base64')===s&&
 (bytes===undefined||Buffer.from(s,'base64').length===bytes);
const crypt=x=>exact(x,['version','iv','data','tag'])&&Number.isSafeInteger(x.version)&&x.version>=1&&
 b64(x.iv,12)&&b64(x.tag,16)&&b64(x.data);
const validManifest=m=>exact(m,['capturedAt','keys','counts','sha256'])&&iso(m.capturedAt)&&digest(m.sha256)&&
 Array.isArray(m.keys)&&m.keys.every(k=>typeof k==='string'&&/^(tokuhara-|personal_)/.test(k)&&k.length<=512)&&
 new Set(m.keys).size===m.keys.length&&object(m.counts)&&Object.entries(m.counts).every(([k,n])=>m.keys.includes(k)&&Number.isSafeInteger(n)&&n>=0)&&
 Buffer.byteLength(JSON.stringify(m))<=256*1024;
const pendingState=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const operator=s=>typeof s==='string'&&s.length>=1&&s.length<=256&&!/[\x00-\x20\x7f]/.test(s);
const reasonCodes=new Set(['INITIAL_BASELINE_REVIEW','STALE_CAPTURE','MISSING_KEY','NEW_KEY_REVIEW','ROW_DROP']);
const failureCodes=new Set(['HOUSEHOLD_MISSING','INVALID_SCHEMA','INVALID_JSON','INVALID_GZIP','SIZE_LIMIT','INVALID_CAPTURE_TIME',
 'MICROSOFT_REAUTH_REQUIRED','MICROSOFT_CONNECT_REQUIRED','DESTINATION_MISMATCH','APP_FOLDER_UNAVAILABLE',
 'OAUTH_SCOPE_MISMATCH','TOKEN_STORE_CONFLICT','TOKEN_STORE_WRITE_FAILED','UPLOAD_NOT_CONFIRMED','UPLOAD_SESSION_FAILED',
 'ONEDRIVE_TRANSPORT_FAILED','DOWNLOAD_NOT_CONFIRMED','DOWNLOAD_FAILED','ARCHIVE_HASH_MISMATCH','DECRYPT_OR_VALIDATION_FAILED',
 'CAPTURE_STALE','CAPTURE_FUTURE','LEDGER_CONFLICT','LEDGER_UNAVAILABLE','BACKUP_STEP_FAILED']);
const phases=new Set(['capture','seal','record-ticket','upload','verify','commit']);
const snapshot=s=>s.exists?s.data():null;
function firestoreNamespace(db,environment){
 check(db&&typeof db.doc==='function'&&typeof db.runTransaction==='function','PRIVATE_DB_REQUIRED');
 check(['staging','production'].includes(environment),'INVALID_ENVIRONMENT');
 return name=>db.doc('backupControlV1_'+environment+'/'+name);
}
async function transaction(db,action){
 // Never log the SDK error (it may contain document data or credentials).
 try{return await db.runTransaction(action)}catch{throw Error('PRIVATE_TRANSACTION_FAILED')}
}
export function firestoreAuthStore({db,environment,pendingKey,now=Date.now}){
 const doc=firestoreNamespace(db,environment),tokenRef=doc('oauthToken');
 check(Buffer.isBuffer(pendingKey)&&pendingKey.length===32,'PENDING_KEY_REQUIRED');
 const ref=(session,state)=>doc('pending_'+hash(JSON.stringify([environment,session,state])));
 const aad=path=>Buffer.from('tk-pending-v1:'+path);
 function encrypt(pending,path){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',pendingKey,iv);cipher.setAAD(aad(path));
  const plain=Buffer.from(JSON.stringify(pending));
  try{const data=Buffer.concat([cipher.update(plain),cipher.final()]);return{version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')}}
  finally{plain.fill(0)}
 }
 function decrypt(record,path){
  check(crypt(record)&&record.version===1,'INVALID_PENDING_RECORD');
  const decipher=createDecipheriv('aes-256-gcm',pendingKey,Buffer.from(record.iv,'base64'));
  decipher.setAAD(aad(path));decipher.setAuthTag(Buffer.from(record.tag,'base64'));
  const plain=Buffer.concat([decipher.update(Buffer.from(record.data,'base64')),decipher.final()]);
  try{return JSON.parse(plain.toString('utf8'))}finally{plain.fill(0)}
 }
 const validPending=(v,t)=>exact(v,['state','verifier','clientId','redirectUri','expiresAt'])&&pendingState(v.state)&&pendingState(v.verifier)&&
  typeof v.clientId==='string'&&v.clientId.length<=128&&v.clientId.length>0&&typeof v.redirectUri==='string'&&v.redirectUri.length<=2048&&
  Number.isSafeInteger(v.expiresAt)&&v.expiresAt>=t&&v.expiresAt<=t+600000;
 return{
  // The OAuth module supplies encrypted ciphertext; raw credentials are never accepted by this store.
  async read(){try{const r=snapshot(await tokenRef.get());check(r===null||crypt(r),'INVALID_TOKEN_RECORD');return r}
   catch{throw Error('PRIVATE_TOKEN_READ_FAILED')}},
  async compareAndSwap(expected,record){
   check((expected===null||Number.isSafeInteger(expected)&&expected>=1)&&crypt(record)&&record.version===(expected??0)+1,'INVALID_TOKEN_RECORD');
   return transaction(db,async tx=>{
    const old=snapshot(await tx.get(tokenRef));check(old===null||crypt(old),'INVALID_TOKEN_RECORD');
    if((old?.version??null)!==expected)return false;
    if(old)tx.set(tokenRef,record);else tx.create(tokenRef,record);
    return true;
   });
  },
  async putPending(session,pending){
   check(operator(session)&&validPending(pending,now()),'INVALID_PENDING_STATE');
   const id=ref(session,pending.state),record=encrypt(pending,id.path);
   return transaction(db,async tx=>{
    if((await tx.get(id)).exists)return false;
    tx.create(id,record);return true;
   });
  },
  async consumePending(session,state){
   if(!operator(session)||!pendingState(state))return null;
   const id=ref(session,state),t=now();
   return transaction(db,async tx=>{
    const record=snapshot(await tx.get(id));if(!record)return null;
    const pending=decrypt(record,id.path);
    // Delete exactly the one-time authorization state, never token/backup/ledger documents.
    tx.delete(id);
    return pending.state===state&&validPending(pending,t)?pending:null;
   });
  }
 };
}
export function firestoreBackupLedger({db,environment,now=Date.now}){
 const doc=firestoreNamespace(db,environment),latestRef=doc('latestVerified');
 const day=slot=>{check(slotOk(slot),'INVALID_SLOT');return doc('day_'+slot)};
 function latest(s){
  const l=snapshot(s);check(l===null||exact(l,['revision','slot','ticket','manifest'])&&Number.isSafeInteger(l.revision)&&l.revision>=1&&
   slotOk(l.slot)&&ticketOk(l.ticket)&&validManifest(l.manifest),'INVALID_BASELINE_RECORD');return l;
 }
 function claimMatches(row,claim){
  return row&&row.status==='claimed'&&uuid(claim?.id)&&row.claimId===claim.id&&row.baselineRevision===claim.baselineRevision;
 }
 return {
  async claim(slot){
   const ref=day(slot),claimId=randomUUID(),createdAt=new Date(now()).toISOString();
   return transaction(db,async tx=>{
    const found=await tx.get(ref);if(found.exists)return{status:'already-claimed'};
    const previous=latest(await tx.get(latestRef)),revision=previous?.revision??0;
    tx.create(ref,{status:'claimed',claimId,baselineRevision:revision,createdAt,ticket:null});
    return {status:'claimed',id:claimId,baselineRevision:revision,previousManifest:previous?.manifest??null};
   });
  },
  async recordTicket(slot,claim,ticket){
   check(ticketOk(ticket),'INVALID_TICKET');
   const ref=day(slot);
   return transaction(db,async tx=>{
    const row=snapshot(await tx.get(ref));
    if(!claimMatches(row,claim)||row.ticket!==null)return false;
    tx.set(ref,{...row,ticket});return true;
   });
  },
  async finish(slot,claim,outcome){
   check(object(outcome)&&['verified','review','failed'].includes(outcome.status),'INVALID_OUTCOME');
   const ref=day(slot),completedAt=new Date(now()).toISOString();
   if(outcome.status==='failed')check(failureCodes.has(outcome.code)&&phases.has(outcome.phase)&&(outcome.ticket===null||ticketOk(outcome.ticket)),'INVALID_OUTCOME');
   else{
    check(ticketOk(outcome.ticket)&&validManifest(outcome.manifest),'INVALID_OUTCOME');
    if(outcome.status==='review')check(Array.isArray(outcome.reasons)&&outcome.reasons.length>0&&outcome.reasons.every(r=>reasonCodes.has(r)),'INVALID_OUTCOME');
   }
   return transaction(db,async tx=>{
    const row=snapshot(await tx.get(ref));if(!claimMatches(row,claim))return false;
    if(outcome.status==='failed'){
     if(row.ticket!==null&&!isDeepStrictEqual(row.ticket,outcome.ticket))return false;
     tx.set(ref,{...row,status:'failed',code:outcome.code,phase:outcome.phase,completedAt});return true;
    }
    if(!isDeepStrictEqual(row.ticket,outcome.ticket))return false;
    const previous=latest(await tx.get(latestRef));
    if((previous?.revision??0)!==row.baselineRevision)return false;
    const reasons=assess(previous?.manifest??null,outcome.manifest);
    if(outcome.status==='verified'&&reasons.length!==0||outcome.status==='review'&&!isDeepStrictEqual(reasons,outcome.reasons))return false;
    if(outcome.status==='verified'){
     if(!previous||Date.parse(outcome.manifest.capturedAt)<=Date.parse(previous.manifest.capturedAt))return false;
     tx.set(latestRef,{revision:previous.revision+1,slot,ticket:outcome.ticket,manifest:outcome.manifest});
    }
    tx.set(ref,{...row,status:outcome.status,manifest:outcome.manifest,completedAt,
     ...(outcome.status==='review'?{reasons:outcome.reasons}:{} )});
    return true;
   });
  },
  // Private operator path only: independently re-read/decrypt/verify before calling;
  // do not expose to the daily job or unauthenticated HTTP route.
  async approveInitialBaseline(slot,{ticket,verifiedManifest}){
   check(ticketOk(ticket)&&validManifest(verifiedManifest),'INVALID_REVIEW_PROOF');
   const ref=day(slot),approvedAt=new Date(now()).toISOString();
   return transaction(db,async tx=>{
    const row=snapshot(await tx.get(ref)),previous=latest(await tx.get(latestRef));
    if(previous||!row||row.status!=='review'||row.baselineRevision!==0||
     !isDeepStrictEqual(row.reasons,['INITIAL_BASELINE_REVIEW'])||!isDeepStrictEqual(row.ticket,ticket)||
     !isDeepStrictEqual(row.manifest,verifiedManifest))return false;
    tx.create(latestRef,{revision:1,slot,ticket,manifest:verifiedManifest});
    tx.set(ref,{...row,status:'verified',approvedAt});return true;
   });
  },
  async health(){
   let last;try{last=latest(await latestRef.get())}catch{return 'LEDGER_UNAVAILABLE'}
   return backupHealth({lastVerifiedAt:last?.manifest.capturedAt,now:new Date(now())});
  }
 };
}
