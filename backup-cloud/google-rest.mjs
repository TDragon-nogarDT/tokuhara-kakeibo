// Minimal, fixed-endpoint Google Cloud REST connectors for isolated STAGING only.
// No third-party dependencies or user-supplied URL. Actual cloud verification is required.
import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
const META='http://metadata.google.internal/computeMetadata/v1/';
const FIRESTORE='https://firestore.googleapis.com/v1/';
const KMS='https://cloudkms.googleapis.com/v1/';
const check=(ok,code)=>{if(!ok)throw Error(code)};
const projectOk=s=>typeof s==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(s)&&s.startsWith('tk-backup-staging-');
const databaseOk=s=>typeof s==='string'&&/^[a-z][a-z0-9-]{2,61}[a-z0-9]$/.test(s)&&s.includes('staging');
const tokenOk=s=>typeof s==='string'&&s.length>0&&s.length<65536&&!/\s/.test(s);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const MAX=768*1024;
async function bodyBytes(response,max=MAX){
 check(response.body&&typeof response.body.getReader==='function','INVALID_GOOGLE_RESPONSE');
 const reader=response.body.getReader();let size=0;const parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;
   check(size<=max,'GOOGLE_RESPONSE_LIMIT');parts.push(Buffer.from(value));}
  return Buffer.concat(parts,size);
 }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
}
async function json(response){try{return JSON.parse((await bodyBytes(response)).toString('utf8'))}catch{throw Error('INVALID_GOOGLE_RESPONSE')}}
async function send(request,url,options){
 try{return await request(url,{...options,redirect:'error',signal:AbortSignal.timeout(30000)})}
 catch{throw Error('GOOGLE_TRANSPORT_FAILED')}
}
function pinnedAccount(project,account){
 check(projectOk(project)&&typeof account==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]@/.test(account)&&account.endsWith('@'+project+'.iam.gserviceaccount.com'),'INVALID_STAGING_IDENTITY');
}
export function cloudRunToken({project,serviceAccount,request,now=Date.now}){
 pinnedAccount(project,serviceAccount);check(typeof request==='function','EXPLICIT_ADAPTER_REQUIRED');
 let cache=null,inflight=null;
 async function metadata(path){
  const response=await send(request,META+path,{headers:{'Metadata-Flavor':'Google'}});
  check(response.status===200&&response.headers.get('Metadata-Flavor')==='Google','METADATA_UNAVAILABLE');
  return response;
 }
 async function acquire(){
  const p=(await bodyBytes(await metadata('project/project-id'),512)).toString('utf8').trim();
  const a=(await bodyBytes(await metadata('instance/service-accounts/default/email'),512)).toString('utf8').trim();
  check(p===project&&a===serviceAccount,'GOOGLE_IDENTITY_MISMATCH');
  const result=await json(await metadata('instance/service-accounts/default/token'));
  check(tokenOk(result.access_token)&&result.token_type==='Bearer'&&Number.isSafeInteger(result.expires_in)&&result.expires_in>120&&result.expires_in<=86400,'INVALID_GOOGLE_TOKEN');
  cache={value:result.access_token,until:now()+(result.expires_in-120)*1000};return cache.value;
 }
 return async()=>{if(cache&&cache.until>now())return cache.value;
  if(!inflight)inflight=acquire().finally(()=>{inflight=null});return inflight};
}
function googleClient(request,getToken){
 check(typeof request==='function'&&typeof getToken==='function','GOOGLE_ADAPTER_REQUIRED');
 return async(url,method='GET',data)=>{
  const token=await getToken();check(tokenOk(token),'INVALID_GOOGLE_TOKEN');
  return send(request,url,{method,headers:{Authorization:'Bearer '+token,...(data!==undefined?{'Content-Type':'application/json'}:{})},
   ...(data!==undefined?{body:JSON.stringify(data)}:{})});
 };
}
const pathOk=p=>typeof p==='string'&&/^backupControlV1_staging\/(oauthToken|latestVerified|day_\d{4}-\d{2}-\d{2}|pending_[0-9a-f]{64}|probe_[0-9a-f-]{36})$/.test(p);
export function firestoreRest({project,database,request,getToken}){
 check(projectOk(project)&&databaseOk(database),'INVALID_STAGING_DATABASE');
 const call=googleClient(request,getToken),base='projects/'+project+'/databases/'+database+'/documents';
 const own=new WeakSet();
 function ref(path){check(pathOk(path),'INVALID_DOCUMENT_PATH');const r={path,get:()=>read(r)};own.add(r);return Object.freeze(r)}
 const validRef=r=>check(own.has(r),'FOREIGN_DOCUMENT_REFERENCE');
 async function read(r,transaction){
  validRef(r);
  const answer=await call(FIRESTORE+base+'/'+r.path+(transaction?'?transaction='+encodeURIComponent(transaction):''));
  if(answer.status===404)return{exists:false,data:()=>undefined};
  check(answer.status===200,'FIRESTORE_READ_FAILED');
  const d=await json(answer),p=d.fields?.payload?.stringValue;
  check(d.name===base+'/'+r.path&&Object.keys(d.fields??{}).length===1&&typeof p==='string'&&Buffer.byteLength(p)<=512*1024,'INVALID_FIRESTORE_DOCUMENT');
  let value;try{value=JSON.parse(p)}catch{throw Error('INVALID_FIRESTORE_DOCUMENT')}
  check(object(value),'INVALID_FIRESTORE_DOCUMENT');
  return{exists:true,data:()=>structuredClone(value)};
 }
 function write(r,value,exists){
  validRef(r);check(object(value),'INVALID_DOCUMENT_VALUE');
  const payload=JSON.stringify(value);check(Buffer.byteLength(payload)<=512*1024,'DOCUMENT_SIZE_LIMIT');
  return{update:{name:base+'/'+r.path,fields:{payload:{stringValue:payload}}},currentDocument:{exists}};
 }
 return {
  doc:ref,
  async runTransaction(fn){
   const begin=await call(FIRESTORE+base+':beginTransaction','POST',{options:{readWrite:{}}});
   check(begin.status===200,'FIRESTORE_BEGIN_FAILED');
   const {transaction}=await json(begin);check(typeof transaction==='string'&&transaction.length>0&&transaction.length<4096&&/^[A-Za-z0-9+/=_-]+$/.test(transaction),'INVALID_TRANSACTION');
   const writes=[];let commitAttempted=false;
   const seen=new Map();
   const tx={
    async get(r){validRef(r);check(writes.length===0,'TRANSACTION_READ_AFTER_WRITE');const result=await read(r,transaction);seen.set(r.path,result.exists);return result},
    create(r,v){validRef(r);check(seen.get(r.path)===false,'TRANSACTION_CREATE_WITHOUT_READ');writes.push(write(r,v,false))},
    set(r,v){validRef(r);check(seen.get(r.path)===true,'TRANSACTION_SET_WITHOUT_READ');writes.push(write(r,v,true))},
    delete(r){validRef(r);check(r.path.startsWith('backupControlV1_staging/pending_')&&seen.get(r.path)===true,'DOCUMENT_DELETE_FORBIDDEN');writes.push({delete:base+'/'+r.path,currentDocument:{exists:true}})}
   };
   try{
    const result=await fn(tx);
    if(writes.length===0){
     const rolled=await call(FIRESTORE+base+':rollback','POST',{transaction});
     check(rolled.status===200,'FIRESTORE_ROLLBACK_FAILED');return result;
    }
    commitAttempted=true;
    const committed=await call(FIRESTORE+base+':commit','POST',{transaction,writes});
    check(committed.status===200,'FIRESTORE_COMMIT_UNCONFIRMED');
    const res=await json(committed);
    check(Array.isArray(res.writeResults)&&res.writeResults.length===writes.length&&typeof res.commitTime==='string','FIRESTORE_COMMIT_UNCONFIRMED');
    return result;
   }catch(error){
    // Do not retry or rollback an ambiguous commit; reconcile using a subsequent read.
    if(!commitAttempted)try{await call(FIRESTORE+base+':rollback','POST',{transaction})}catch{}
    throw error;
   }
  }
 };
}
export function crc32c(bytes){
 let crc=0xffffffff;
 for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0x82f63b78:0)}
 return (crc^0xffffffff)>>>0;
}
function decoded(s,max){
 check(typeof s==='string'&&s.length>0&&s.length<Math.ceil(max/3)*4+4,'INVALID_KMS_BYTES');
 const b=Buffer.from(s,'base64');check(b.length<=max&&b.toString('base64')===s,'INVALID_KMS_BYTES');return b;
}
export function kmsBackupKey({project,keyName,request,getToken}){
 check(projectOk(project)&&typeof keyName==='string'&&keyName.startsWith('projects/'+project+'/locations/')&&
  /^projects\/[a-z0-9-]+\/locations\/[a-z0-9-]+\/keyRings\/[a-z0-9-]+\/cryptoKeys\/[a-z0-9-]+$/.test(keyName)&&keyName.endsWith('-staging'),'INVALID_STAGING_KMS_KEY');
 const call=googleClient(request,getToken),aad=Buffer.from('tk-backup-staging-key-v1:'+keyName);
 async function operation(name,b){
  const response=await call(KMS+keyName+':'+name,'POST',b);check(response.status===200,'KMS_OPERATION_FAILED');return json(response);
 }
 const common={additionalAuthenticatedData:aad.toString('base64'),additionalAuthenticatedDataCrc32c:String(crc32c(aad))};
 return {
  async wrapKey(plain){
   check(Buffer.isBuffer(plain)&&plain.length===32,'INVALID_DATA_KEY');
   const r=await operation('encrypt',{...common,plaintext:plain.toString('base64'),plaintextCrc32c:String(crc32c(plain))});
   const c=decoded(r.ciphertext,65535);
   check(typeof r.name==='string'&&r.name.startsWith(keyName+'/cryptoKeyVersions/')&&r.verifiedPlaintextCrc32c===true&&r.verifiedAdditionalAuthenticatedDataCrc32c===true&&
    String(crc32c(c))===r.ciphertextCrc32c,'KMS_INTEGRITY_FAILED');return c;
  },
  async unwrapKey(c){
   check(Buffer.isBuffer(c)&&c.length>0&&c.length<65536,'INVALID_WRAPPED_KEY');
   const r=await operation('decrypt',{...common,ciphertext:c.toString('base64'),ciphertextCrc32c:String(crc32c(c))});
   const plain=decoded(r.plaintext,32);
   if(plain.length!==32||String(crc32c(plain))!==r.plaintextCrc32c){plain.fill(0);throw Error('KMS_INTEGRITY_FAILED')}
   return plain;
  }
 };
}
// A real preflight writes one synthetic probe to each isolated database; no OneDrive or Firebase call.
export async function stagedCloudPreflight({authDb,ledgerDb,kms}){
 check(authDb!==ledgerDb,'SEPARATE_DB_HANDLES_REQUIRED');
 const secret=randomUUID(),path='backupControlV1_staging/probe_'+secret;
 for(const db of [authDb,ledgerDb]){
  const ref=db.doc(path);
  await db.runTransaction(async tx=>{check(!(await tx.get(ref)).exists,'PROBE_EXISTS');tx.create(ref,{probe:secret,kind:'synthetic'});return true});
  const read=await ref.get();check(read.exists&&read.data().probe===secret,'PROBE_ROUNDTRIP_FAILED');
 }
 const sample=randomBytes(32);let plain;
 try{plain=await kms.unwrapKey(await kms.wrapKey(sample));check(timingSafeEqual(sample,plain),'KMS_ROUNDTRIP_FAILED')}
 finally{sample.fill(0);plain?.fill(0)}
 return {status:'passed',mode:'staging-synthetic-preflight'};
}
