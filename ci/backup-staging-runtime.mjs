// Composition for a future isolated STAGING job only. No live deployment, default network, or production path.
import {firestoreAuthStore,firestoreBackupLedger} from './backup-firestore.mjs';
import {oneDriveAuth,createOneDriveAuthorization} from './onedrive-auth.mjs';
import {oneDriveBackup} from './onedrive-backup.mjs';
import {dailyBackupJob} from './backup-job.mjs';
import {tkValidateBackupData as validate,tkRestoreDeepEqual as equal} from '../backup-integrity.mjs';
const check=(cond,code)=>{if(!cond)throw Error(code)};
export function stagingBackupRuntime({environment,authDb,ledgerDb,pendingKey,tokenKey,
 microsoft,request,capture,wrapKey,unwrapKey,notify,now=Date.now}){
 check(environment==='staging','STAGING_ONLY');
 check(authDb&&ledgerDb&&authDb!==ledgerDb,'SEPARATE_DB_HANDLES_REQUIRED');
 check(typeof request==='function'&&[capture,wrapKey,unwrapKey,notify,now].every(f=>typeof f==='function'),'EXPLICIT_ADAPTERS_REQUIRED');
 check(microsoft&&typeof microsoft==='object','MICROSOFT_CONFIG_REQUIRED');
 // The caller must verify the two handles refer to distinct isolated databases via IAM;
 // JavaScript reference inequality is not a security boundary.
 const store=firestoreAuthStore({db:authDb,environment,pendingKey,now});
 const ledger=firestoreBackupLedger({db:ledgerDb,environment,now});
 const {clientId,clientSecret,redirectUri,expectedDriveId,expectedRootId}=microsoft;
 const auth=oneDriveAuth({clientId,clientSecret,redirectUri,expectedDriveId,expectedRootId,tokenKey,store,
  consumePending:store.consumePending,request,now});
 const target=oneDriveBackup({getAccessToken:auth.getAccessToken,expectedDriveId,expectedRootId,request});
 return {
  // Only a private authenticated operator surface may call authorization methods.
  async beginAuthorization(operatorSession){
   const {url,pending}=createOneDriveAuthorization({clientId,redirectUri,now:now()});
   check(await store.putPending(operatorSession,pending)===true,'AUTH_STATE_STORE_FAILED');
   return {url}; // Pending verifier/state record stays encrypted in private storage.
  },
  completeAuthorization:auth.connect,
  runDaily:()=>dailyBackupJob({now,ledger,capture,validate,equal,wrapKey,unwrapKey,
   createOnly:target.createOnly,readExact:target.readExact,notify}),
  health:()=>ledger.health()
  // No initial baseline approval, deletion, production data source or retry endpoint.
 };
}
