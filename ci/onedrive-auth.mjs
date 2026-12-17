// Server-only OAuth primitives. No default secret store, callback HTTP server or live login.
// The caller must authenticate the operator, store pending state privately and consume it atomically.
import {randomBytes,createHash,timingSafeEqual,createCipheriv,createDecipheriv} from 'node:crypto';
const BASE='https://login.microsoftonline.com/consumers/oauth2/v2.0';
const GRAPH='https://graph.microsoft.com/v1.0/me/drive/special/approot?$select=id,folder,parentReference';
const PERMISSION='Files.ReadWrite.AppFolder';
const SCOPE='https://graph.microsoft.com/'+PERMISSION+' offline_access';
const check=(ok,code)=>{if(!ok)throw Error(code)};
const fail=code=>{throw Error(code)};
const safeString=(s,max=65536)=>typeof s==='string'&&s.length>0&&s.length<=max&&!/[\x00-\x20\x7f]/.test(s);
const secret=()=>randomBytes(32).toString('base64url');
function redirect(value){
 let u;try{u=new URL(value)}catch{fail('INVALID_REDIRECT_URI')}
 check(u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.search&&u.href===value,'INVALID_REDIRECT_URI');
 return value;
}
function matches(a,b){
 if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;
 const x=Buffer.from(a,'utf8'),y=Buffer.from(b,'utf8');
 return x.length===y.length&&timingSafeEqual(x,y);
}
async function responseJson(response){
 try{
  const reader=response.body.getReader(),parts=[];let length=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;
   check(length<=256*1024,'RESPONSE_LIMIT');parts.push(Buffer.from(value));}
   return JSON.parse(Buffer.concat(parts,length).toString('utf8'));
  }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 }catch{fail('INVALID_OAUTH_RESPONSE')}
}
export function createOneDriveAuthorization({clientId,redirectUri,now=Date.now()}){
 check(safeString(clientId,128)&&Number.isSafeInteger(now),'INVALID_CLIENT_CONFIG');
 redirect(redirectUri);
 const state=secret(),verifier=secret(),challenge=createHash('sha256').update(verifier).digest('base64url');
 const params=new URLSearchParams({client_id:clientId,response_type:'code',redirect_uri:redirectUri,
  response_mode:'query',scope:SCOPE,state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'});
 // Only url may be returned to the browser. Pending is private and expires in 10 minutes.
 return {url:BASE+'/authorize?'+params,pending:{state,verifier,clientId,redirectUri,expiresAt:now+600000}};
}
export function oneDriveAuth({clientId,clientSecret,redirectUri,expectedDriveId,expectedRootId,
 tokenKey,store,consumePending,request=globalThis.fetch,now=Date.now}){
 check(safeString(clientId,128)&&safeString(clientSecret,4096)&&safeString(expectedDriveId,512)&&safeString(expectedRootId,512),'INVALID_CLIENT_CONFIG');
 redirect(redirectUri);
 check(Buffer.isBuffer(tokenKey)&&tokenKey.length===32,'TOKEN_ENCRYPTION_KEY_REQUIRED');
 check(typeof store?.read==='function'&&typeof store?.compareAndSwap==='function'&&typeof consumePending==='function','PRIVATE_STORE_REQUIRED');
 // Bind ciphertext to the application, redirect and selected destination.
 const binding=JSON.stringify(['tk-onedrive-auth-v1',clientId,redirectUri,expectedDriveId,expectedRootId]);
 function encrypt(refresh,version){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',tokenKey,iv);
  cipher.setAAD(Buffer.from(binding+'|'+version));
  return {version,iv:iv.toString('base64'),data:Buffer.concat([cipher.update(refresh,'utf8'),cipher.final()]).toString('base64'),tag:cipher.getAuthTag().toString('base64')};
 }
 function decrypt(record){
  try{
   check(Number.isSafeInteger(record.version)&&record.version>=1&&record.version<Number.MAX_SAFE_INTEGER,'INVALID_TOKEN_RECORD');
   const iv=Buffer.from(record.iv,'base64'),tag=Buffer.from(record.tag,'base64'),data=Buffer.from(record.data,'base64');
   check(iv.length===12&&tag.length===16&&data.length>0&&data.length<=65536,'INVALID_TOKEN_RECORD');
   const d=createDecipheriv('aes-256-gcm',tokenKey,iv);d.setAAD(Buffer.from(binding+'|'+record.version));d.setAuthTag(tag);
   const clear=Buffer.concat([d.update(data),d.final()]);
   try{const refresh=clear.toString('utf8');check(safeString(refresh),'INVALID_TOKEN_RECORD');return refresh}
   finally{clear.fill(0)}
  }catch{fail('TOKEN_RECORD_DECRYPT_FAILED')}
 }
 async function send(url,options){
  try{return await request(url,{...options,redirect:'error',signal:AbortSignal.timeout(30000)})}
  catch{fail('OAUTH_TRANSPORT_FAILED')}
 }
 async function exchange(params){
  const response=await send(BASE+'/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,...params,scope:SCOPE}).toString()});
  const result=await responseJson(response);
  if(response.status!==200){
   if(result?.error==='invalid_grant'||result?.error==='interaction_required')fail('MICROSOFT_REAUTH_REQUIRED');
   fail('OAUTH_TOKEN_REQUEST_FAILED');
  }
  const scopes=typeof result.scope==='string'?result.scope.split(/\s+/).map(x=>x.replace(/^https:\/\/graph\.microsoft\.com\//i,'').toLowerCase()):[];
  check(scopes.includes(PERMISSION.toLowerCase())&&scopes.every(x=>[PERMISSION.toLowerCase(),'offline_access'].includes(x)),'OAUTH_SCOPE_MISMATCH');
  check(result.token_type?.toLowerCase()==='bearer'&&safeString(result.access_token)&&safeString(result.refresh_token)&&
   Number.isSafeInteger(result.expires_in)&&result.expires_in>120&&result.expires_in<=86400,'INVALID_OAUTH_TOKEN');
  return result;
 }
 async function pin(access){
  const response=await send(GRAPH,{method:'GET',headers:{Authorization:'Bearer '+access}});
  check(response.status===200,'APP_FOLDER_UNAVAILABLE');
  const item=await responseJson(response);
  check(item?.id===expectedRootId&&item.parentReference?.driveId===expectedDriveId&&item.folder&&typeof item.folder==='object','DESTINATION_MISMATCH');
 }
 async function read(){
  try{return await store.read()}catch{fail('TOKEN_STORE_READ_FAILED')}
 }
 async function save(expectedVersion,record){
  let ok;try{ok=await store.compareAndSwap(expectedVersion,record)}catch{fail('TOKEN_STORE_WRITE_FAILED')}
  check(ok===true,'TOKEN_STORE_CONFLICT');
 }
 let cached=null,inFlight=null;
 async function refresh(){
  const current=await read();check(current!=null,'MICROSOFT_CONNECT_REQUIRED');
  const result=await exchange({grant_type:'refresh_token',refresh_token:decrypt(current)});
  // Microsoft does not revoke older refresh tokens on each refresh; still use CAS and fail closed on conflicts.
  // Save the rotated token BEFORE returning access. Pin the destination before saving.
  await pin(result.access_token);
  await save(current.version,encrypt(result.refresh_token,current.version+1));
  cached={access:result.access_token,expiresAt:now()+(result.expires_in-120)*1000};
  return cached.access;
 }
 return {
  // Caller must already verify a private logged-in operator session and same-session callback.
  async connect({code,state,operatorSession}){
   check(safeString(code)&&safeString(state,128)&&safeString(operatorSession,256),'INVALID_AUTH_CALLBACK');
   check(await read()==null,'ALREADY_CONNECTED');
   // consumePending atomically gets+deletes pending state for this authenticated operator's session.
   let pending;try{pending=await consumePending(operatorSession,state)}catch{fail('AUTH_STATE_UNAVAILABLE')}
   check(pending&&matches(state,pending.state)&&pending.clientId===clientId&&pending.redirectUri===redirectUri&&
    Number.isSafeInteger(pending.expiresAt)&&pending.expiresAt>=now()&&pending.expiresAt<=now()+600000&&
    /^[A-Za-z0-9_-]{43}$/.test(pending.verifier),'AUTH_STATE_INVALID');
   const result=await exchange({grant_type:'authorization_code',code,redirect_uri:redirectUri,code_verifier:pending.verifier});
   await pin(result.access_token);
   await save(null,encrypt(result.refresh_token,1));
   return {status:'connected'}; // no credentials or destination metadata
  },
  async getAccessToken(){
   if(cached&&cached.expiresAt>now())return cached.access;
   if(!inFlight)inFlight=refresh().finally(()=>{inFlight=null});
   return inFlight;
  }
 };
}
