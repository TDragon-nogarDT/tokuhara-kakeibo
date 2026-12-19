// Android/mobile browser handoff prototype. No Microsoft OAuth, external network, folder permission or paid service.
// Caller must authenticate and bind these callbacks to the current Firebase user and environment.
import {sealLocalBackup,unsealLocalBackup} from './browser-local-backup.mjs';
import {tkRestoreDeepEqual} from '../backup-integrity.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code)};
const MAX_AGE=10*60*1000;
const preparedFiles=new WeakSet();
const SHARE_LIMIT=10*1000*1000; // free sync candidate's documented upload ceiling; not a Web Share limit
export async function prepareMobileBackup({getSnapshot,assertSession,key,now=Date.now}){
 await assertSession();
 const snapshot=await getSnapshot();await assertSession();
 const captured=Date.parse(snapshot?._date),t=now();
 check(Number.isFinite(captured)&&captured<=t+120000&&captured>=t-MAX_AGE,'STALE_SNAPSHOT');
 const archive=await sealLocalBackup(snapshot,key);
 const recovered=await unsealLocalBackup(archive.bytes,key,{expectedId:archive.id,expectedHash:archive.sha256});
 check(tkRestoreDeepEqual(snapshot,recovered),'BACKUP_VERIFY_MISMATCH');
 await assertSession();
 // Only encrypted payload remains; no plaintext snapshot, password or recovery code is returned.
 const file=new File([archive.bytes],archive.name,{type:'application/octet-stream'});
 const prepared=Object.freeze({file,sha256:archive.sha256,id:archive.id,preparedAt:now(),
  syncCandidateSizeOk:file.size<=SHARE_LIMIT,cloudSync:'unverified'});preparedFiles.add(prepared);return prepared;
}
const filename=/^tk-kakeibo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tkb$/;
export function mobileBackupHandoff({prepared,assertCurrentSession,now=Date.now,
 navigator=globalThis.navigator,document=globalThis.document,urlApi=globalThis.URL,
 later=globalThis.setTimeout}){
 const file=prepared?.file;
 check(preparedFiles.has(prepared)&&file instanceof File&&filename.test(file.name)&&file.name==='tk-kakeibo-'+prepared.id+'.tkb'&&file.type==='application/octet-stream'&&
  /^[0-9a-f]{64}$/.test(prepared.sha256)&&Number.isSafeInteger(prepared.preparedAt)&&prepared.cloudSync==='unverified','INVALID_PREPARED_BACKUP');
 check(typeof assertCurrentSession==='function','SESSION_GUARD_REQUIRED');
 let state='prepared';
 const cloudSync='unverified';
 function canDispatch(){
  check(state==='prepared','HANDOFF_ALREADY_ATTEMPTED');
  check(assertCurrentSession()===true,'SESSION_CHANGED'); // sync only, before native gesture API
  check(now()>=prepared.preparedAt&&now()-prepared.preparedAt<=MAX_AGE,'PREPARED_BACKUP_EXPIRED');
  check(navigator?.userActivation?.isActive!==false,'USER_GESTURE_REQUIRED');
 }
 function canShare(){
  try{return typeof navigator?.share==='function'&&typeof navigator?.canShare==='function'&&navigator.canShare({files:[file]})===true}
  catch{return false}
 }
 return {
  canShare,
  status:()=>({status:state,cloudSync}),
  // Invoke synchronously from a user's actual click/tap. Don't await preparation inside that click.
  // The OS sheet lets the user choose a target; its completion does not prove the selected target or cloud arrival.
  share(){
   canDispatch();check(canShare(),'FILE_SHARE_UNAVAILABLE');
   state='sharing';
   let pending;try{pending=navigator.share({files:[file]})}catch(error){
    state=error?.name==='AbortError'?'prepared':'handoff-unknown';return Promise.resolve({status:state,cloudSync});
   }
   return Promise.resolve(pending).then(()=>{state='shared-unverified';return {status:state,cloudSync}},
    error=>{state=error?.name==='AbortError'?'prepared':'handoff-unknown';return {status:state,cloudSync}});
  },
  // Fallback: user explicitly invokes download and then uploads the file using the OneDrive app.
  // Clicking an anchor doesn't prove the file was actually written, so do not report verified.
  download(){
   canDispatch();check(document?.body&&typeof document.createElement==='function'&&typeof urlApi?.createObjectURL==='function'&&
    typeof urlApi.revokeObjectURL==='function'&&typeof later==='function','DOWNLOAD_UNAVAILABLE');
   const url=urlApi.createObjectURL(file);let anchor;
   try{
    anchor=document.createElement('a');anchor.href=url;anchor.download=file.name;anchor.rel='noopener';anchor.hidden=true;
    document.body.appendChild(anchor);state='download-unverified';anchor.click();
   }catch{state='handoff-unknown'}
   finally{
    try{anchor?.remove()}catch{}
    // Android Chrome may need time to consume a blob URL. Revoke after the handoff, not immediately.
    later(()=>urlApi.revokeObjectURL(url),60000);
   }
   return {status:state,cloudSync};
  }
 };
}
