// Browser-compatible, no network, Microsoft app registration, paid KMS, or Firebase write.
// File format v1 is synthetic-only; real app backups use scoped v2.
import {tkValidateBackupData,tkRestoreDeepEqual} from './backup-integrity.mjs';
const MAX=32*1024*1024,ENC_MAX=46*1024*1024;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const check=(ok,code)=>{if(!ok)throw Error(code)};
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const iso=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const random=n=>crypto.getRandomValues(new Uint8Array(n));
const b64=a=>{let text='';for(let i=0;i<a.length;i+=8192)text+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(text)};
function unb64(s,max){
 check(typeof s==='string'&&s.length>0&&s.length<=Math.ceil(max/3)*4&&/^[A-Za-z0-9+/]+={0,2}$/.test(s),'INVALID_ENCRYPTED_FILE');
 let raw;try{raw=atob(s)}catch{throw Error('INVALID_ENCRYPTED_FILE')}
 const a=Uint8Array.from(raw,x=>x.charCodeAt(0));check(a.length<=max&&b64(a)===s,'INVALID_ENCRYPTED_FILE');return a;
}
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const scopeOk=s=>typeof s==='string'&&/^(staging|production):[A-Za-z0-9_-]{1,128}$/.test(s);
const keyOk=k=>k&&k.type==='secret'&&k.extractable===false&&k.algorithm?.name==='HKDF'&&k.usages.length===1&&k.usages.includes('deriveKey');
const toCode=bytes=>b64(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export async function importRecoveryCode(code){
 check(typeof code==='string'&&/^[A-Za-z0-9_-]{43}$/.test(code),'INVALID_RECOVERY_CODE');
 const bytes=unb64(code.replace(/-/g,'+').replace(/_/g,'/')+'=',32);
 try{check(bytes.length===32&&toCode(bytes)===code,'INVALID_RECOVERY_CODE');
  return await crypto.subtle.importKey('raw',bytes,'HKDF',false,['deriveKey'])}
 finally{bytes.fill(0)}
}
export async function createRecoveryMaterial(){
 const bytes=random(32);try{
  const recoveryCode=toCode(bytes),key=await crypto.subtle.importKey('raw',bytes,'HKDF',false,['deriveKey']);
  return {recoveryCode,key}; // display once to operator; never log or sync code
 }finally{bytes.fill(0)}
}
async function derive(key,salt){
 check(keyOk(key),'RECOVERY_KEY_REQUIRED');
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:encoder.encode('tk-local-backup-v1')},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function validated(snapshot){
 check(snapshot&&typeof snapshot==='object'&&!Array.isArray(snapshot)&&snapshot.schemaVersion===1&&snapshot._version===2&&iso(snapshot._date),'INVALID_SNAPSHOT');
 const {schemaVersion,_version,_date,...data}=snapshot;
 try{tkValidateBackupData(data)}catch{throw Error('INVALID_SNAPSHOT')}
}
const nameFor=id=>{check(uuid(id),'INVALID_ID');return 'tk-kakeibo-'+id+'.tkb'};
export async function sealLocalBackup(snapshot,key,{scope}={}){
 check(scope===undefined||scopeOk(scope),'INVALID_SCOPE');const version=scope===undefined?1:2;
 validated(snapshot);
 const data=encoder.encode(JSON.stringify(version===1?snapshot:{scope,snapshot}));check(data.length<=MAX,'BACKUP_TOO_LARGE');
 const id=crypto.randomUUID(),salt=random(32),iv=random(12);
 try{
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('tk-local-backup-v'+version+':'+id),tagLength:128},await derive(key,salt),data);
  const bytes=encoder.encode(JSON.stringify({v:version,id,salt:b64(salt),iv:b64(iv),data:b64(new Uint8Array(encrypted))}));
  check(bytes.length<=ENC_MAX,'BACKUP_TOO_LARGE');return {id,name:nameFor(id),bytes,sha256:await digest(bytes)};
 }finally{data.fill(0)}
}
export async function unsealLocalBackup(bytes,key,{expectedHash,expectedId,expectedScope}={}){
 check(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=ENC_MAX,'INVALID_ENCRYPTED_FILE');
 if(expectedHash!==undefined)check(await digest(bytes)===expectedHash,'BACKUP_HASH_MISMATCH');
 let e;try{e=JSON.parse(decoder.decode(bytes))}catch{throw Error('INVALID_ENCRYPTED_FILE')}
 check(e&&Object.keys(e).sort().join(',')==='data,id,iv,salt,v'&&(e.v===1||e.v===2)&&uuid(e.id)&&(expectedId===undefined||e.id===expectedId),'INVALID_ENCRYPTED_FILE');
 check(expectedScope===undefined?e.v===1:e.v===2&&scopeOk(expectedScope),'BACKUP_SCOPE_REQUIRED');
 const salt=unb64(e.salt,32),iv=unb64(e.iv,12),data=unb64(e.data,MAX+16);
 check(salt.length===32&&iv.length===12&&data.length>=16,'INVALID_ENCRYPTED_FILE');
 let plain;try{
  plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode('tk-local-backup-v'+e.v+':'+e.id),tagLength:128},await derive(key,salt),data));
 }catch{throw Error('DECRYPTION_FAILED')}
 try{const payload=JSON.parse(decoder.decode(plain));
  if(e.v===2)check(payload&&Object.keys(payload).sort().join(',')==='scope,snapshot'&&payload.scope===expectedScope,'BACKUP_SCOPE_MISMATCH');
  const snapshot=e.v===2?payload.snapshot:payload;validated(snapshot);return snapshot}
 finally{plain.fill(0)}
}
// The user must explicitly select this dedicated folder UNDER their OneDrive sync root.
// Browser APIs cannot confirm the actual OneDrive account or cloud sync status.
export const FOLDER_NAME='Tokuhara-Kakeibo-Backup';
export function localFolderDestination(handle,{syntheticOneSync=false}={}){
 // The Android smoke test uses the already-configured empty test folder.
 // The normal backup path must still use the dedicated production-name folder.
 const expected=syntheticOneSync===true?'OneSyncFiles':FOLDER_NAME;
 check(handle?.kind==='directory'&&handle.name===expected,'WRONG_BACKUP_FOLDER');
 async function permission(){
  check(typeof handle.queryPermission==='function'&&await handle.queryPermission({mode:'readwrite'})==='granted','FOLDER_PERMISSION_REQUIRED');
 }
 return {
  permission,
  async createOnly(archive,{assertSession=()=>{}}={}){
   await permission();await assertSession();
   check(archive.name===nameFor(archive.id)&&archive.bytes instanceof Uint8Array&&await digest(archive.bytes)===archive.sha256,'INVALID_ENCRYPTED_FILE');
   // Existing random name is rejected. Web File System Access has no true create-exclusive
   // operation: protection is probabilistic across processes, strengthened by exclusive writer where supported.
   try{await handle.getFileHandle(archive.name);throw Error('BACKUP_ALREADY_EXISTS')}
   catch(error){if(error?.name!=='NotFoundError')throw error}
   await assertSession();
   const file=await handle.getFileHandle(archive.name,{create:true});
   const prior=await file.getFile();check(prior.size===0,'BACKUP_ALREADY_EXISTS');
   await assertSession();
   const writer=await file.createWritable({keepExistingData:false,mode:'exclusive'});
   try{await assertSession();await writer.write(archive.bytes);await assertSession();await writer.close()}
   catch{try{await writer.abort()}catch{}throw Error('LOCAL_WRITE_UNCONFIRMED')}
  },
  async readExact(id){
   await permission();
   const h=await handle.getFileHandle(nameFor(id)),file=await h.getFile();
   check(file.size>0&&file.size<=ENC_MAX,'INVALID_ENCRYPTED_FILE');return new Uint8Array(await file.arrayBuffer());
  }
 };
}
const slotOf=t=>new Date(t).toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
// Called only while the app is active, after a secure Firebase read session is verified.
// Store must perform atomic claim/record/finish. No retry after ambiguous write, no deletion.
// A successful status is LOCAL only; OneDrive cloud synchronization is not proven.
export async function runLocalBackup({now=Date.now,store,getSnapshot,destination,key,assertSession,scope}){
 const slot=slotOf(now());
 try{check(keyOk(key),'RECOVERY_KEY_REQUIRED');await destination.permission();await assertSession()}
 catch{return {status:'setup-required',slot}}
 let claimed;try{claimed=await store.claim(slot)}catch{return {status:'state-unavailable',slot}}
 if(!claimed)return {status:'skipped',slot};
 let phase='capture',ticket=null;
 try{
  const snapshot=await getSnapshot();await assertSession();validated(snapshot);
  const captured=Date.parse(snapshot._date),t=now();
  check(captured<=t+120000&&captured>=t-10*60000,'STALE_SNAPSHOT');
  phase='encrypt';const archive=await sealLocalBackup(snapshot,key,{scope});await assertSession();
  ticket={id:archive.id,sha256:archive.sha256};phase='record';
  check(await store.record(slot,ticket)===true,'STATE_CONFLICT');
  phase='write';await assertSession();await destination.createOnly(archive,{assertSession});
  phase='verify';const received=await destination.readExact(archive.id);
  const restored=await unsealLocalBackup(received,key,{expectedId:archive.id,expectedHash:archive.sha256,expectedScope:scope});
  check(tkRestoreDeepEqual(snapshot,restored),'BACKUP_VERIFY_MISMATCH');await assertSession();
  phase='finish';check(await store.finish(slot,{status:'local-verified',ticket})===true,'STATE_CONFLICT');
  return {status:'local-verified',slot,cloudSync:'unverified'};
 }catch{
  try{await store.finish(slot,{status:'review',ticket,phase})}catch{}
  return {status:'review',slot,phase};
 }
}

// Ordinary browser download: filename isolates production and staging from the old direct-save filter.
export function downloadBackupName(id,scope){
 check(uuid(id)&&scopeOk(scope),'INVALID_BACKUP_FILE');
 return 'tk-kakeibo-download-'+(scope.startsWith('production:')?'prod':'stage')+'-'+id+'.tkb';
}
export function backupFileId(name,scope){
 check(typeof name==='string'&&scopeOk(scope),'INVALID_BACKUP_FILE');
 const match=/^tk-kakeibo-(?:(download-(?:prod|stage))-)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.tkb$/.exec(name);
 check(match&&(!match[1]||name===downloadBackupName(match[2],scope)),'INVALID_BACKUP_FILE');return match[2];
}
export function dispatchBackupDownload({name,bytes},{doc=globalThis.document,urlApi=globalThis.URL,later=globalThis.setTimeout}={}){
 check(doc?.body&&typeof doc.createElement==='function'&&typeof urlApi?.createObjectURL==='function'&&typeof later==='function','DOWNLOAD_UNAVAILABLE');
 const url=urlApi.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));let anchor;
 try{anchor=doc.createElement('a');anchor.href=url;anchor.download=name;anchor.hidden=true;doc.body.appendChild(anchor);anchor.click()}
 finally{try{anchor?.remove()}catch{}later(()=>urlApi.revokeObjectURL(url),60_000)}
}
export async function runDownloadBackup({now=Date.now,store,getSnapshot,key,assertSession,scope,dispatch,maxBytes}){
 const slot=slotOf(now());let ticket=null,phase='capture',reason='snapshot-read';
 try{check(keyOk(key)&&scopeOk(scope)&&typeof dispatch==='function','SETUP_REQUIRED');await assertSession()}
 catch{return {status:'setup-required',slot}}
 let claimed;try{claimed=await store.claim(slot,'download',{now:now()})}catch{return {status:'state-unavailable',slot}}
 if(!claimed)return {status:'skipped',slot};
 try{
  const snapshot=await getSnapshot();reason='session-or-pause';await assertSession();
  reason='invalid-snapshot';validated(snapshot);
  const captured=Date.parse(snapshot._date),t=now();reason='stale-snapshot';check(captured<=t+120000&&captured>=t-10*60000,'STALE_SNAPSHOT');
  phase='encrypt';reason='encryption-failed';const archive=await sealLocalBackup(snapshot,key,{scope});
  reason='free-sync-size-limit';check(archive.bytes.length<=maxBytes,'FREE_SYNC_SIZE_LIMIT');
  reason='encryption-mismatch';const recovered=await unsealLocalBackup(archive.bytes,key,{expectedId:archive.id,expectedHash:archive.sha256,expectedScope:scope});
  check(tkRestoreDeepEqual(snapshot,recovered),'BACKUP_VERIFY_MISMATCH');reason='session-or-pause';await assertSession();
  ticket={id:archive.id,sha256:archive.sha256};phase='record';reason='journal-record';check(await store.record(slot,ticket)===true,'STATE_CONFLICT');
  phase='write';reason='session-or-pause';await assertSession();reason='day-changed';check(slotOf(now())===slot,'DAY_CHANGED');
  // A throw during or after dispatch is ambiguous: never retry, even if click did not return.
  reason='download-dispatch';dispatch({name:downloadBackupName(archive.id,scope),bytes:archive.bytes});
  phase='finish';reason='journal-finish';check(await store.finish(slot,{status:'download-requested',ticket})===true,'STATE_CONFLICT');
  return {status:'download-requested',slot,cloudSync:'unverified'};
 }catch(err){
  // Snapshot includes session/visibility/opt-in checks. Never persist arbitrary exception text.
  if(['SESSION_OR_VISIBILITY_CHANGED','INVALID_SESSION_GUARD','SESSION_CHANGED','BACKUP_PAUSED'].includes(err?.message))reason='session-or-pause';
  if(reason==='snapshot-read'){
   // Existing exporter messages are mapped to fixed categories, not copied.
   if(err?.message==='認証できません')reason='source-auth';
   else if(err?.message==='アプリ認証（App Check）を取得できません')reason='source-app-check';
   else if(/^バックアップ元の取得に失敗 \(HTTP [1-5][0-9]{2}\)$/.test(err?.message??''))reason='source-http';
   else if(err?.message==='バックアップ元のETagがありません')reason='source-etag';
   else if(err?.message==='家計データが存在しないか形式が不正です')reason='invalid-snapshot';
  }
  if(err?.message==='BACKUP_TOO_LARGE')reason='free-sync-size-limit';
  try{await store.finish(slot,{status:'review',ticket,phase,reason,failedAt:now()})}catch{}
  return {status:'review',slot,phase,reason};
 }
}
