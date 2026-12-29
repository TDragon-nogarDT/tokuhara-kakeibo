// Integration candidate only. No Firebase or Microsoft calls here; caller supplies the existing
// authenticated read and app visibility guards. Never instantiate from a public smoke page.
import {createRecoveryMaterial,importRecoveryCode,localFolderDestination,runLocalBackup,unsealLocalBackup,FOLDER_NAME,runDownloadBackup,downloadBackupName,backupFileId,dispatchBackupDownload} from './onesync-crypto.mjs';
import {openLocalBackupStore,downloadRetryState,backupFailureDetails} from './onesync-store.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code)};
export const ONESYNC_FREE_MAX_BYTES=10_000_000;
const slotOf=t=>new Date(t).toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
const modeOf=s=>s?.mode==='download'?'download':'folder';
const enabledOf=s=>modeOf(s)==='download'?s?.downloadEnabled===true&&s.enabled===false:s?.enabled===true;
const validScope=s=>typeof s==='string'&&/^(staging|production):[A-Za-z0-9_-]{1,128}$/.test(s);
// Calendar math uses already-converted JST day labels, not the device timezone.
const DAY=86400000,isoDay=t=>new Date(t).toISOString().slice(0,10);
const dayTime=s=>{const t=Date.parse(s+'T00:00:00Z');check(/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(t)&&isoDay(t)===s,'INVALID_HISTORY_DATE');return t};
const monday=t=>t-((new Date(t).getUTCDay()+6)%7)*DAY;
const monthStart=(t,offset)=>{const d=new Date(t);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+offset);return isoDay(+d)};
export function summarizeBackupHistory(today,rows){
 const end=dayTime(today),dailyFrom=isoDay(end-29*DAY),weeklyFrom=isoDay(monday(end)-11*7*DAY),monthlyFrom=monthStart(end,-23);
 check(Array.isArray(rows),'INVALID_HISTORY');
 const records=new Map(),details=new Map();
 for(const row of rows){
  if(!row||typeof row.slot!=='string')continue;
  try{dayTime(row.slot)}catch{continue}
  if(row.slot<monthlyFrom||row.slot>today)continue;
  const status=['local-verified','download-requested','download-verified','claimed','review'].includes(row.status)?row.status:'review';
  // Ambiguous duplicate records must not be counted as verified.
  if(records.has(row.slot)){records.set(row.slot,'review');details.delete(row.slot)}else{records.set(row.slot,status);details.set(row.slot,backupFailureDetails(row))}
 }
 const saved=[...records].filter(([,s])=>['local-verified','download-verified'].includes(s)).map(([d])=>d).sort().reverse();
 const daily=saved.filter(d=>d>=dailyFrom);
 const select=(from,key)=>{const seen=new Set();return saved.filter(d=>{if(d<from)return false;const k=key(d);if(seen.has(k))return false;seen.add(k);return true})};
 const weekly=select(weeklyFrom,d=>isoDay(monday(dayTime(d)))),monthly=select(monthlyFrom,d=>d.slice(0,7));
 const recent=Array.from({length:7},(_,i)=>{const slot=isoDay(end-i*DAY);return {slot,status:records.get(slot)??'not-attempted',...details.get(slot)}});
 return {today,dailyFrom,weeklyFrom,monthlyFrom,daily,weekly,monthly,distinctCount:new Set([...daily,...weekly,...monthly]).size,recordCount:saved.length,recent,cloudSync:'unverified'};
}
export function createOneSyncController({getScope,assertSession,isActive,getSnapshot,openStore=openLocalBackupStore,now=Date.now,dispatchDownload=dispatchBackupDownload}){
 check([getScope,assertSession,isActive,getSnapshot,openStore,now,dispatchDownload].every(f=>typeof f==='function'),'INVALID_DEPENDENCIES');
 const scope=getScope();check(validScope(scope),'INVALID_SCOPE');
 const guard=()=>{check(getScope()===scope&&isActive()===true,'SESSION_OR_VISIBILITY_CHANGED');const result=assertSession(scope);check(result!==false&&!(result&&typeof result.then==='function'),'INVALID_SESSION_GUARD')};
 async function useStore(fn){
  guard();const store=await openStore({scope});
  try{guard();return await fn(store)}finally{store.close()}
 }
 return {
  async beginEnrollment(){
   guard();
   const already=await useStore(s=>s.getSetup());
   check(!already,'SETUP_EXISTS');
   let {key,recoveryCode}=await createRecoveryMaterial();guard();
   let consumed=false;const started=now();const discard=()=>{consumed=true;key=null;recoveryCode=null};
   return {recoveryCode,async confirm({reenteredCode,handle,explicitOptIn}){
    guard();check(!consumed&&now()>=started&&now()-started<=10*60_000,'ENROLLMENT_EXPIRED');
    check(explicitOptIn===true&&reenteredCode===recoveryCode,'RECOVERY_CONFIRMATION_REQUIRED');
    const target=localFolderDestination(handle);await target.permission();guard();
    const remembered=await useStore(async s=>{guard();return s.rememberSetup({key,handle,confirmedRecovery:true,remember:true})});
    discard();guard();check(remembered===true,'SETUP_EXISTS');
    return {status:'configured',folderName:FOLDER_NAME};
   },cancel(){discard()}};
  },
  async status(){
   return useStore(async s=>{const setup=await s.getSetup(),slot=slotOf(now());const job=await s.getJob(slot),lastVerifiedSlot=await s.getLastVerified();guard();
    const lastVerifiedJob=lastVerifiedSlot?await s.getJob(lastVerifiedSlot):null;
    const latestDownload=typeof s.getLatestDownload==='function'?await s.getLatestDownload():null;guard();
    return {configured:!!setup,mode:modeOf(setup),enabled:enabledOf(setup),lastVerifiedSlot,lastVerifiedMethod:lastVerifiedJob?.method??'folder',slot,jobStatus:job?.status??'not-attempted',failure:backupFailureDetails(job),retryState:modeOf(setup)==='download'?downloadRetryState(job,slot,now()):'none',
     latestDownload:latestDownload?{slot:latestDownload.slot,name:downloadBackupName(latestDownload.job.ticket.id,scope),status:latestDownload.job.status}:null,cloudSync:'unverified'};
   });
  },
  async history(){
   return useStore(async s=>{
    const setup=await s.getSetup(),today=slotOf(now());guard();
    check(setup,'SETUP_REQUIRED');
    // An older cached store can coexist briefly with this controller during an update.
    check(typeof s.getHistory==='function','HISTORY_UNAVAILABLE');
    const rows=await s.getHistory(monthStart(dayTime(today),-23),today);guard();
    return summarizeBackupHistory(today,rows);
   });
  },
  // Read-only check of the ONE exact file corresponding to the latest verified journal.
  // No directory enumeration, file creation, decryption, key export or cloud access.
  async verifyLatest({automatic=false,expectedSlot=null}={}){
   return useStore(async s=>{
    const setup=await s.getSetup(),slot=await s.getLastVerified();guard();
    if(!setup||!slot)return {slot:null,status:'no-record',cloudSync:'unverified'};
    const result=status=>({slot,status,cloudSync:'unverified'});
    // The periodic check is narrower than a user's explicit manual inspection.
    if(automatic&&(!enabledOf(setup)||modeOf(setup)!=='folder'||slot!==expectedSlot))return result('not-ready');
    const job=await s.getJob(slot);guard();
    const id=job?.ticket?.id,expected=job?.ticket?.sha256;
    if(job?.status!=='local-verified'||typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)||typeof expected!=='string'||!/^[0-9a-f]{64}$/.test(expected))return result('unavailable');
    const handle=setup.handle;
    try{
     localFolderDestination(handle);
     const permission=await handle.queryPermission({mode:'readwrite'});guard();
     if(permission!=='granted')return result('permission-required');
     if(automatic){const current=await s.getSetup();guard();if(!enabledOf(current)||modeOf(current)!=='folder'||await s.getLastVerified()!==slot)return result('not-ready');guard();}
     const entry=await handle.getFileHandle('tk-kakeibo-'+id+'.tkb',{create:false});guard();
     const file=await entry.getFile();guard();
     if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>ONESYNC_FREE_MAX_BYTES)return result('mismatch');
     const bytes=await file.arrayBuffer();guard();
     if(bytes.byteLength!==file.size)return result('mismatch');
     const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');guard();
     return result(hash===expected?'matched':'mismatch');
    }catch(err){guard();return result(err?.name==='NotFoundError'?'missing':err?.name==='NotAllowedError'?'permission-required':'unavailable')}
   });
  },
  async setMode(mode,{explicitOptIn}={}){
   check(['folder','download'].includes(mode)&&explicitOptIn===true,'MODE_CONFIRMATION_REQUIRED');
   return useStore(async s=>{const setup=await s.getSetup();guard();check(setup&&!enabledOf(setup)&&setup.enabled!==true&&setup.downloadEnabled!==true,'BACKUP_PAUSE_REQUIRED');
    if(mode==='folder')localFolderDestination(setup.handle);
    check(await s.setMode(mode),'BACKUP_PAUSE_REQUIRED');guard();return {mode,enabled:false};
   });
  },
  async verifyDownloaded({file}){
   return useStore(async s=>{
    const setup=await s.getSetup(),entry=await s.getLatestDownload();guard();
    check(setup&&entry&&file&&file.name===downloadBackupName(entry.job.ticket.id,scope)&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=ONESYNC_FREE_MAX_BYTES,'INVALID_BACKUP_FILE');
    const bytes=new Uint8Array(await file.arrayBuffer());guard();check(bytes.length===file.size,'INVALID_BACKUP_FILE');
    await unsealLocalBackup(bytes,setup.key,{expectedId:entry.job.ticket.id,expectedHash:entry.job.ticket.sha256,expectedScope:scope});guard();
    check(await s.confirmDownload(entry.slot,entry.job.ticket),'STATE_CONFLICT');guard();
    return {slot:entry.slot,status:'download-verified',cloudSync:'unverified'};
   });
  },
  async setEnabled(enabled){
   guard();check(typeof enabled==='boolean','INVALID_ENABLED');return useStore(async s=>{guard();check(await s.setEnabled(enabled),'SETUP_REQUIRED');return {enabled}});
  },
  async folderAccess(){
   return useStore(async s=>{const setup=await s.getSetup();guard();if(!setup||modeOf(setup)==='download')return null;
    const handle=setup.handle;localFolderDestination(handle);
    const permission=await handle.queryPermission({mode:'readwrite'});guard();
    return {permission,async request(){guard();check(typeof handle.requestPermission==='function','FOLDER_PERMISSION_REQUIRED');const result=await handle.requestPermission({mode:'readwrite'});guard();return result}};
   });
  },
  // A caller must explicitly enable this in an authenticated active app session.
  async runIfDue({enabled}={}){
   if(enabled!==true)return {status:'disabled'};
   return useStore(async store=>{
    const setup=await store.getSetup();guard();
    if(!setup)return {status:'setup-required'};
    if(!enabledOf(setup))return {status:'disabled'};
    const slot=slotOf(now()),previous=await store.getJob(slot);guard();
    const mode=modeOf(setup);
    if(previous&&(mode!=='download'||downloadRetryState(previous,slot,now())!=='due'))return {status:'skipped',slot,jobStatus:previous.status,cloudSync:'unverified'};
    const stillEnabled=async()=>{guard();const current=await store.getSetup();check(enabledOf(current)&&modeOf(current)===mode,'BACKUP_PAUSED');guard()};
    const snapshot=async()=>{await stillEnabled();const data=await getSnapshot(scope);await stillEnabled();return data};
    if(mode==='download')return runDownloadBackup({now,store,getSnapshot:snapshot,key:setup.key,assertSession:stillEnabled,scope,dispatch:dispatchDownload,maxBytes:ONESYNC_FREE_MAX_BYTES});
    const target=localFolderDestination(setup.handle);let oversize=false;
    const destination={
     async permission(){await stillEnabled();await target.permission();guard()},
     async createOnly(archive){
      await stillEnabled();if(archive.bytes.length>ONESYNC_FREE_MAX_BYTES){oversize=true;throw Error('FREE_SYNC_SIZE_LIMIT')}
      // The underlying target also checks permission, existing name, and local readback.
      await target.createOnly(archive,{assertSession:stillEnabled});
     },
     async readExact(id){guard();const bytes=await target.readExact(id);guard();return bytes}
    };
    const result=await runLocalBackup({now,store,getSnapshot:snapshot,destination,key:setup.key,assertSession:stillEnabled,scope});
    return {...result,cloudSync:'unverified',...(oversize?{reason:'free-sync-size-limit'}:{})};
   });
  },
  // Independent recovery works without the browser's stored key. Preview ONLY: never write Firebase.
  async inspectRestore({file,recoveryCode}){
   guard();check(file&&typeof file.name==='string'&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=ONESYNC_FREE_MAX_BYTES,'INVALID_BACKUP_FILE');
   const id=backupFileId(file.name,scope);const key=await importRecoveryCode(recoveryCode);guard();
   const bytes=new Uint8Array(await file.arrayBuffer());guard();check(bytes.length===file.size,'INVALID_BACKUP_FILE');
   const snapshot=await unsealLocalBackup(bytes,key,{expectedId:id,expectedScope:scope});guard();
   return {status:'decrypted-preview',snapshot,origin:'unverified',applied:false};
  }
 };
}
