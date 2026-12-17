// Server-only daily job orchestration. No real source, scheduler, persistent ledger or notification adapter.
// The private ledger must implement atomic claims, ticket recording and compare-and-swap completion.
import {nativeHousehold,seal,unseal,assess} from './backup-generation.mjs';
const codes=new Set(['HOUSEHOLD_MISSING','INVALID_SCHEMA','INVALID_JSON','INVALID_GZIP','SIZE_LIMIT','INVALID_CAPTURE_TIME',
 'MICROSOFT_REAUTH_REQUIRED','MICROSOFT_CONNECT_REQUIRED','DESTINATION_MISMATCH','APP_FOLDER_UNAVAILABLE',
 'OAUTH_SCOPE_MISMATCH','TOKEN_STORE_CONFLICT','TOKEN_STORE_WRITE_FAILED','UPLOAD_NOT_CONFIRMED','UPLOAD_SESSION_FAILED',
 'ONEDRIVE_TRANSPORT_FAILED','DOWNLOAD_NOT_CONFIRMED','DOWNLOAD_FAILED','ARCHIVE_HASH_MISMATCH','DECRYPT_OR_VALIDATION_FAILED',
 'CAPTURE_STALE','CAPTURE_FUTURE','LEDGER_CONFLICT','LEDGER_UNAVAILABLE']);
const safeError=e=>codes.has(e?.message)?e.message:'BACKUP_STEP_FAILED';
const checked=(ok,code)=>{if(!ok)throw Error(code)};
const slotOf=t=>new Date(t).toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
export async function dailyBackupJob({now=Date.now,ledger,capture,validate,equal,wrapKey,unwrapKey,createOnly,readExact,notify}){
 const start=now();checked(Number.isSafeInteger(start),'INVALID_RUN_TIME');
 const slot=slotOf(start);
 // One claim per JST day. Do not expire and reassign a possibly uploaded candidate automatically.
 let claim;
 try{claim=await ledger.claim(slot)}catch{claim=null}
 if(!claim||claim.status!=='claimed'){
  if(claim?.status==='already-claimed')return {status:'skipped',slot};
  let notificationOk=true;
  try{await notify({slot,status:'failed',code:'LEDGER_UNAVAILABLE'})}catch{notificationOk=false}
  return {status:'failed',slot,code:'LEDGER_UNAVAILABLE',notificationOk};
 }
 let phase='capture',ticket=null,outcome;
 try{
  const input=await capture();
  const date=Date.parse(input.capturedAt);
  checked(Number.isFinite(date)&&date<=now()+120000,'CAPTURE_FUTURE');
  checked(date>=start-26*3600000,'CAPTURE_STALE');
  const backup=nativeHousehold(input.bytes,{capturedAt:input.capturedAt,validate});
  phase='seal';
  const sealed=await seal(backup,{validate,wrapKey});
  ticket={id:sealed.id,sha256:sealed.sha256};
  phase='record-ticket';
  // Atomically save exact candidate ID/hash before external side effects.
  checked(await ledger.recordTicket(slot,claim,ticket)===true,'LEDGER_CONFLICT');
  phase='upload';
  await createOnly(ticket.id,sealed.bytes);
  phase='verify';
  const read=await readExact(ticket.id);
  const recovered=await unseal(read,{expectedId:ticket.id,expectedHash:ticket.sha256,validate,unwrapKey,equal});
  const reasons=assess(claim.previousManifest??null,recovered.manifest);
  outcome=reasons.length?{status:'review',reasons,ticket,manifest:recovered.manifest}:
   {status:'verified',ticket,manifest:recovered.manifest};
  phase='commit';
  checked(await ledger.finish(slot,claim,outcome)===true,'LEDGER_CONFLICT');
 }catch(error){
  const code=safeError(error);
  // Unknown upload/commit result is retained for operator reconciliation; do not reuse the slot or send another file.
  const failed={status:'failed',code,phase,ticket};let recorded=false;
  try{recorded=await ledger.finish(slot,claim,failed)===true}catch{}
  let notificationOk=true;
  try{await notify({slot,status:'failed',code,phase,recorded})}catch{notificationOk=false}
  return {status:'failed',slot,code,phase,recorded,notificationOk};
 }
 if(outcome.status==='review'){
  let notificationOk=true;
  try{await notify({slot,status:'review',reasons:outcome.reasons})}catch{notificationOk=false}
  return {status:'review',slot,reasons:outcome.reasons,notificationOk};
 }
 return {status:'verified',slot}; // No private manifest, hash, token or data in public output.
}
