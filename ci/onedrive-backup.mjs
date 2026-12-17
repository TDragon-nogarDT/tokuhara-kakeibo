// Server-only transport. No scheduler, token persistence, deletion, or Firebase access.
// A real token provider and independently verified destination pin are required at activation.
import {createHash} from 'node:crypto';
const MAX=32*1024*1024, GRAPH='https://graph.microsoft.com/v1.0';
const fail=code=>{throw Error(code)};
const check=(condition,code)=>{if(!condition)fail(code)};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const nameFor=id=>{check(typeof id==='string'&&uuid.test(id),'INVALID_ID');return 'tk-backup-v1-'+id+'.json.enc'};
const validPin=x=>typeof x==='string'&&x.length>0&&x.length<=512&&!/[\s/\\?#%]/.test(x)&&x!=='.'&&x!=='..';
const safeLink=raw=>{
 let url;try{url=new URL(raw)}catch{fail('INVALID_STORAGE_URL')}
 // Personal OneDrive only; fail closed if Microsoft uses an unfamiliar host.
 const host=url.hostname.toLowerCase();
 check(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.hash&&
  ['1drv.com','storage.live.com','onedrive.com'].some(d=>host===d||host.endsWith('.'+d)),'INVALID_STORAGE_URL');
 return url.href;
};
async function bounded(response,max){
 check(response.body&&typeof response.body.getReader==='function','INVALID_RESPONSE_BODY');
 const reader=response.body.getReader(),parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;
  size+=value.length;check(size<=max,'RESPONSE_SIZE_LIMIT');parts.push(Buffer.from(value));}
  return Buffer.concat(parts,size);
 }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
}
async function json(response){
 try{return JSON.parse((await bounded(response,256*1024)).toString('utf8'))}
 catch{fail('INVALID_GRAPH_RESPONSE')}
}
const b64=(s,n)=>typeof s==='string'&&s.length>0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s)&&
 Buffer.from(s,'base64').toString('base64')===s&&(n===undefined||Buffer.from(s,'base64').length===n);
function requireEnvelope(id,bytes){
 check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=MAX,'ARCHIVE_SIZE_LIMIT');
 let e;try{e=JSON.parse(bytes.toString('utf8'))}catch{fail('ENCRYPTED_ARCHIVE_REQUIRED')}
 check(e&&Object.keys(e).sort().join(',')==='data,id,iv,key,tag,v'&&e.v===1&&e.id===id&&
 b64(e.iv,12)&&b64(e.tag,16)&&b64(e.key)&&b64(e.data),'ENCRYPTED_ARCHIVE_REQUIRED');
}
export function oneDriveBackup({getAccessToken,expectedDriveId,expectedRootId,request=globalThis.fetch}){
 check(typeof getAccessToken==='function'&&typeof request==='function','TOKEN_PROVIDER_REQUIRED');
 check(validPin(expectedDriveId)&&validPin(expectedRootId),'DESTINATION_PIN_REQUIRED');
 async function send(url,options={}){
  try{return await request(url,{...options,redirect:'manual',signal:AbortSignal.timeout(120000)})}
  catch{fail('ONEDRIVE_TRANSPORT_FAILED')} // Never expose raw URL, token, or server error payload.
 }
 async function graph(path,options={}){
  let token;try{token=await getAccessToken()}catch{fail('TOKEN_UNAVAILABLE')}
  check(typeof token==='string'&&token.length>0&&!/\s/.test(token),'TOKEN_UNAVAILABLE');
  return send(GRAPH+path,{...options,headers:{...options.headers,Authorization:'Bearer '+token}});
 }
 async function root(){
  const response=await graph('/me/drive/special/approot?$select=id,folder,parentReference');
  check(response.status===200,'APP_FOLDER_UNAVAILABLE');
  const item=await json(response);
  check(item?.id===expectedRootId&&item.parentReference?.driveId===expectedDriveId&&item.folder&&typeof item.folder==='object','DESTINATION_MISMATCH');
  return '/drives/'+encodeURIComponent(expectedDriveId)+'/items/'+encodeURIComponent(expectedRootId);
 }
 const pathFor=(root,id)=>root+':/'+nameFor(id)+':';
 return {
  async createOnly(id,bytes){
   requireEnvelope(id,bytes);
   const folder=await root(),name=nameFor(id);
   const response=await graph(pathFor(folder,id)+'/createUploadSession',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({item:{'@microsoft.graph.conflictBehavior':'fail',name}})
   });
   check(response.status===200,'UPLOAD_SESSION_FAILED');
   const session=await json(response);
   const url=safeLink(session?.uploadUrl);
   // Whole archive fits Microsoft's <60 MiB request limit; no automatic retry or overwrite.
   const uploaded=await send(url,{method:'PUT',headers:{'Content-Length':String(bytes.length),
    'Content-Range':'bytes 0-'+(bytes.length-1)+'/'+bytes.length,'Content-Type':'application/octet-stream'},body:bytes});
   check(uploaded.status===201,'UPLOAD_NOT_CONFIRMED');
   const item=await json(uploaded);
   check(item?.name===name&&item.size===bytes.length&&validPin(item.id)&&
    item.parentReference?.id===expectedRootId&&item.parentReference?.driveId===expectedDriveId,'UPLOAD_METADATA_MISMATCH');
   return {id,sha256:createHash('sha256').update(bytes).digest('hex')};
  },
  async readExact(id){
   nameFor(id);
   const folder=await root();
   const response=await graph(pathFor(folder,id)+'/content');
   check(response.status===302,'DOWNLOAD_NOT_CONFIRMED');
   const downloaded=await send(safeLink(response.headers.get('location')));
   check(downloaded.status===200,'DOWNLOAD_FAILED');
   const bytes=await bounded(downloaded,MAX);
   requireEnvelope(id,bytes);
   return bytes; // verifyCandidate independently compares hash, decrypts, and checks manifest.
  }
 };
}
