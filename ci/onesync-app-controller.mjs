// Integration candidate only. No Firebase or Microsoft calls here; caller supplies the existing
// authenticated read and app visibility guards. Never instantiate from a public smoke page.
import {createRecoveryMaterial,importRecoveryCode,localFolderDestination,runLocalBackup,unsealLocalBackup,FOLDER_NAME} from './browser-local-backup.mjs';
import {openLocalBackupStore} from './browser-local-store.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code)};
export const ONESYNC_FREE_MAX_BYTES=10_000_000;
const slotOf=t=>new Date(t).toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
const validScope=s=>typeof s==='string'&&/^(staging|production):[A-Za-z0-9_-]{1,128}$/.test(s);
export function createOneSyncController({getScope,assertSession,isActive,getSnapshot,openStore=openLocalBackupStore,now=Date.now}){
 check([getScope,assertSession,isActive,getSnapshot,openStore,now].every(f=>typeof f==='function'),'INVALID_DEPENDENCIES');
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
   return useStore(async s=>{const setup=await s.getSetup(),slot=slotOf(now());const job=await s.getJob(slot);guard();
    return {configured:!!setup,slot,jobStatus:job?.status??'not-attempted',cloudSync:'unverified'};
   });
  },
  // A caller must explicitly enable this in an authenticated active app session.
  async runIfDue({enabled}={}){
   if(enabled!==true)return {status:'disabled'};
   return useStore(async store=>{
    const setup=await store.getSetup();guard();
    if(!setup)return {status:'setup-required'};
    const slot=slotOf(now()),previous=await store.getJob(slot);guard();
    if(previous)return {status:'skipped',slot,jobStatus:previous.status,cloudSync:'unverified'};
    const target=localFolderDestination(setup.handle);let oversize=false;
    const destination={
     async permission(){guard();await target.permission();guard()},
     async createOnly(archive){
      guard();if(archive.bytes.length>ONESYNC_FREE_MAX_BYTES){oversize=true;throw Error('FREE_SYNC_SIZE_LIMIT')}
      // The underlying target also checks permission, existing name, and local readback.
      await target.createOnly(archive,{assertSession:guard});
     },
     async readExact(id){guard();const bytes=await target.readExact(id);guard();return bytes}
    };
    const result=await runLocalBackup({now,store,getSnapshot:async()=>{guard();const data=await getSnapshot(scope);guard();return data},destination,key:setup.key,assertSession:guard});
    return {...result,cloudSync:'unverified',...(oversize?{reason:'free-sync-size-limit'}:{})};
   });
  },
  // Independent recovery works without the browser's stored key. Preview ONLY: never write Firebase.
  async inspectRestore({file,recoveryCode}){
   guard();check(file&&typeof file.name==='string'&&/^tk-kakeibo-[0-9a-f-]{36}\.tkb$/.test(file.name)&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=ONESYNC_FREE_MAX_BYTES,'INVALID_BACKUP_FILE');
   const key=await importRecoveryCode(recoveryCode);guard();
   const bytes=new Uint8Array(await file.arrayBuffer());guard();check(bytes.length===file.size,'INVALID_BACKUP_FILE');
   const snapshot=await unsealLocalBackup(bytes,key,{expectedId:file.name.slice(11,-4)});guard();
   return {status:'decrypted-preview',snapshot,origin:'unverified',applied:false};
  }
 };
}
