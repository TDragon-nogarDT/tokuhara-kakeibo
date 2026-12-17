// Synthetic OAuth fixtures only; never connect to Microsoft or use actual credentials.
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {createOneDriveAuthorization,oneDriveAuth} from './onedrive-auth.mjs';
const clientId='synthetic-client',clientSecret='synthetic-secret',redirectUri='https://synthetic.invalid/callback';
const expectedDriveId='synthetic-drive',expectedRootId='synthetic-folder',tokenKey=randomBytes(32);
let time=Date.parse('2026-12-18T03:00:00Z'),record=null,pending=null,mode='ok',calls=[],rotation=0;
const begin=()=>{
 const auth=createOneDriveAuthorization({clientId,redirectUri,now:time});
 const url=new URL(auth.url);
 assert.equal(url.origin,'https://login.microsoftonline.com');
 assert.equal(url.pathname,'/consumers/oauth2/v2.0/authorize');
 assert.equal(url.searchParams.get('scope'),'https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access');
 assert.equal(url.searchParams.get('code_challenge'),createHash('sha256').update(auth.pending.verifier).digest('base64url'));
 assert(!auth.url.includes(auth.pending.verifier));assert(!auth.url.includes(clientSecret));
 pending=auth.pending;return auth.pending.state;
};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
const request=async(url,opt)=>{
 calls.push(url);assert.equal(opt.redirect,'error');
 if(url==='https://login.microsoftonline.com/consumers/oauth2/v2.0/token'){
  const body=new URLSearchParams(opt.body);assert.equal(body.get('client_secret'),clientSecret);
  assert.equal(body.get('scope'),'https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access');
  if(body.get('grant_type')==='authorization_code'){
   assert.equal(body.get('code'),'synthetic-code');assert.equal(body.get('redirect_uri'),redirectUri);
   assert.match(body.get('code_verifier'),/^[A-Za-z0-9_-]{43}$/);
  }else{
   assert.equal(body.get('grant_type'),'refresh_token');assert.equal(body.get('refresh_token'),'synthetic-refresh-'+rotation);
  }
  if(mode==='revoked')return response({error:'invalid_grant',error_description:'sensitive'},400);
  if(mode==='network')throw Error('secret leak simulation');
  rotation++;
  return response({token_type:'Bearer',expires_in:3600,scope:mode==='broad'?'Files.ReadWrite.All Files.ReadWrite.AppFolder':'Files.ReadWrite.AppFolder',
   access_token:'synthetic-access-'+rotation,refresh_token:mode==='missing-refresh'?undefined:'synthetic-refresh-'+rotation});
 }
 assert.equal(url,'https://graph.microsoft.com/v1.0/me/drive/special/approot?$select=id,folder,parentReference');
 assert.equal(opt.headers.Authorization,'Bearer synthetic-access-'+rotation);
 return response({id:mode==='wrong-folder'?'other':expectedRootId,folder:{},parentReference:{driveId:mode==='wrong-drive'?'other':expectedDriveId}});
};
const store={
 async read(){return record&&structuredClone(record)},
 async compareAndSwap(expected,next){
  if(mode==='store-fail')throw Error('secret leak simulation');
  if(mode==='store-conflict'||expected!==(record?.version??null))return false;
  record=structuredClone(next);return true;
 }
};
const consumePending=async(session,state)=>{
 if(session!=='operator' || state!==pending?.state)return null;
 const p=pending;pending=null;return p;
};
const make=(overrides={})=>oneDriveAuth({clientId,clientSecret,redirectUri,expectedDriveId,expectedRootId,tokenKey,store,consumePending,request,now:()=>time,...overrides});
const connect=(provider,state,operatorSession='operator')=>provider.connect({state,code:'synthetic-code',operatorSession});
assert.throws(()=>createOneDriveAuthorization({clientId,redirectUri:'http://synthetic.invalid/'}),/INVALID_REDIRECT_URI/);
let state=begin();await assert.rejects(connect(make(),state,'wrong-operator'),/AUTH_STATE_INVALID/);
await assert.rejects(connect(make(),'wrong-state'),/AUTH_STATE_INVALID/);
assert.equal(calls.length,0);
time+=600001;await assert.rejects(connect(make(),state),/AUTH_STATE_INVALID/);
assert.equal(calls.length,0);
for(const [m,error] of [['broad','OAUTH_SCOPE_MISMATCH'],['wrong-drive','DESTINATION_MISMATCH'],['wrong-folder','DESTINATION_MISMATCH'],['missing-refresh','INVALID_OAUTH_TOKEN'],['store-conflict','TOKEN_STORE_CONFLICT'],['store-fail','TOKEN_STORE_WRITE_FAILED'],['network','OAUTH_TRANSPORT_FAILED']]){
 mode=m;state=begin();await assert.rejects(connect(make(),state),new RegExp(error));assert.equal(record,null);
 await assert.rejects(connect(make(),state),/AUTH_STATE_INVALID/);
}
mode='ok';state=begin();const p=make();
assert.deepEqual(await connect(p,state),{status:'connected'});
assert.equal(record.version,1);assert(!JSON.stringify(record).includes('synthetic-refresh'));
await assert.rejects(connect(p,state),/ALREADY_CONNECTED/);
const before=calls.length;
const tokens=await Promise.all([p.getAccessToken(),p.getAccessToken(),p.getAccessToken()]);
assert.equal(new Set(tokens).size,1);assert.equal(calls.length-before,2);
assert.equal(record.version,2);
assert.equal(await p.getAccessToken(),tokens[0]);assert.equal(calls.length-before,2);
time+=3600000;
assert.notEqual(await p.getAccessToken(),tokens[0]);assert.equal(record.version,3);
const last=structuredClone(record),lastRotation=rotation;
for(const [m,error] of [['revoked','MICROSOFT_REAUTH_REQUIRED'],['wrong-drive','DESTINATION_MISMATCH'],['store-conflict','TOKEN_STORE_CONFLICT'],['store-fail','TOKEN_STORE_WRITE_FAILED'],['network','OAUTH_TRANSPORT_FAILED']]){
 mode=m;rotation=lastRotation;
 await assert.rejects(make().getAccessToken(),new RegExp(error));
 assert.deepEqual(record,last);
}
mode='ok';rotation=lastRotation;
record.tag=randomBytes(16).toString('base64');
const count=calls.length;await assert.rejects(make().getAccessToken(),/TOKEN_RECORD_DECRYPT_FAILED/);assert.equal(calls.length,count);
record=last;await assert.rejects(make({expectedDriveId:'other'}).getAccessToken(),/TOKEN_RECORD_DECRYPT_FAILED/);
assert.equal(calls.length,count);
tokenKey.fill(0);
console.log('PASS: OneDrive OAuth PKCE, one-time state, narrow scope, destination pin, encrypted rotation, singleflight and fail-closed authentication');
