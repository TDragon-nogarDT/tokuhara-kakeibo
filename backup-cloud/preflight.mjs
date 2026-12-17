// Initial live execution is explicitly synthetic-only; no OneDrive/Firebase or scheduler.
import {cloudRunToken,firestoreRest,kmsBackupKey,stagedCloudPreflight} from './google-rest.mjs';
export async function preflight({env,request}){
 if(env.BACKUP_MODE!=='staging-synthetic-preflight'||env.BACKUP_PREFLIGHT_APPROVED!=='YES')
  throw Error('PREFLIGHT_NOT_APPROVED');
 const project=env.BACKUP_PROJECT_ID,serviceAccount=env.BACKUP_SERVICE_ACCOUNT;
 const authDatabase=env.BACKUP_AUTH_DATABASE,ledgerDatabase=env.BACKUP_LEDGER_DATABASE;
 if(!authDatabase||!ledgerDatabase||authDatabase===ledgerDatabase)throw Error('SEPARATE_DATABASES_REQUIRED');
 const getToken=cloudRunToken({project,serviceAccount,request});
 const authDb=firestoreRest({project,database:authDatabase,request,getToken});
 const ledgerDb=firestoreRest({project,database:ledgerDatabase,request,getToken});
 const kms=kmsBackupKey({project,keyName:env.BACKUP_KMS_KEY,request,getToken});
 return stagedCloudPreflight({authDb,ledgerDb,kms});
}
// Run only when directly invoked; module imports do not call external services.
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 try{console.log(JSON.stringify(await preflight({env:process.env,request:globalThis.fetch})))}
 catch{console.error(JSON.stringify({status:'failed',mode:'staging-synthetic-preflight'}));process.exitCode=1}
}
