// Mock Graph only; no Microsoft account, real data, network or cloud changes.
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {seal,unseal} from './backup-generation.mjs';
import {oneDriveBackup} from './onedrive-backup.mjs';
import {tkValidateBackupData as validate,tkRestoreDeepEqual as equal} from '../backup-integrity.mjs';
const backup={schemaVersion:1,_version:2,_date:'2026-12-18T03:00:00.000Z',
 'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),
 'tokuhara-month-2026-12-v2':JSON.stringify({variableExpenses:[]})};
let wrapped;
const archive=await seal(backup,{validate,wrapKey:async key=>{wrapped=Buffer.from(key);return randomBytes(32)}});
const {id,bytes,sha256}=archive,name='tk-backup-v1-'+id+'.json.enc';
const rootId='root-id',driveId='drive-id',token='synthetic-token';
const up='https://example.up.1drv.com/session',down='https://example.files.1drv.com/download';
const graph='https://graph.microsoft.com/v1.0/me/drive/';
const file='https://graph.microsoft.com/v1.0/drives/'+driveId+'/items/'+rootId+':/'+name+':';
let calls=[],stored=null,mode='normal';
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
const request=async (url,opt)=>{
 calls.push({url,opt});
 assert.equal(opt.redirect,'manual');
 if(url.startsWith('https://graph.microsoft.com/v1.0/')){
  assert.equal(opt.headers.Authorization,'Bearer '+token);
  if(url.includes('/special/approot'))return response({id:mode==='wrong-root'?'wrong':rootId,folder:{},parentReference:{driveId:mode==='wrong-drive'?'wrong':driveId}});
  if(url===file+'/createUploadSession'){
   assert.equal(opt.method,'POST');
   assert.equal(JSON.parse(opt.body).item['@microsoft.graph.conflictBehavior'],'fail');
   return response({uploadUrl:mode==='unsafe-upload'?'https://1drv.com.evil.invalid/path':up});
  }
  if(url===file+'/content')return new Response(null,{status:302,headers:{Location:mode==='unsafe-download'?'https://evil.invalid/path':down}});
 }
 assert(!opt.headers?.Authorization);
 if(url===up){
  assert.equal(opt.method,'PUT');
  assert.equal(opt.headers['Content-Range'],'bytes 0-'+(bytes.length-1)+'/'+bytes.length);
  assert.deepEqual(opt.body,bytes);
  if(mode==='conflict'||stored)return response({},409);
  if(mode==='network-error')throw Error('secret URL '+up);
  stored=Buffer.from(bytes);
  return response({id:'file-id',name,size:bytes.length,parentReference:{id:rootId,driveId}},mode==='overwrite'?200:201);
 }
 if(url===down)return new Response(mode==='oversize'?Buffer.alloc(32*1024*1024+1):stored,{status:200});
 assert.fail('unexpected request');
};
const adapter=oneDriveBackup({getAccessToken:async()=>token,expectedDriveId:driveId,expectedRootId:rootId,request});
assert.deepEqual(await adapter.createOnly(id,bytes),{id,sha256});
assert.deepEqual(await adapter.readExact(id),bytes);
const payload=await unseal(await adapter.readExact(id),{expectedId:id,expectedHash:sha256,validate,equal,unwrapKey:async()=>Buffer.from(wrapped)});
assert.deepEqual(payload.backup,backup);
assert.equal(createHash('sha256').update(stored).digest('hex'),sha256);
await assert.rejects(adapter.createOnly(id,bytes),/UPLOAD_NOT_CONFIRMED/);
assert.deepEqual(stored,bytes);
for(const m of ['wrong-root','wrong-drive','unsafe-upload','network-error','conflict','overwrite']){
 stored=null;mode=m;
 await assert.rejects(adapter.createOnly(id,bytes),/DESTINATION_MISMATCH|INVALID_STORAGE_URL|ONEDRIVE_TRANSPORT_FAILED|UPLOAD_NOT_CONFIRMED/);
 if(['wrong-root','wrong-drive','unsafe-upload'].includes(m))assert(!stored);
}
stored=Buffer.from(bytes);
for(const m of ['unsafe-download','oversize']){
 mode=m;await assert.rejects(adapter.readExact(id),/INVALID_STORAGE_URL|RESPONSE_SIZE_LIMIT/);
}
const start=calls.length;
await assert.rejects(adapter.createOnly(id,Buffer.from(JSON.stringify(backup))),/ENCRYPTED_ARCHIVE_REQUIRED/);
await assert.rejects(adapter.readExact('../outside'),/INVALID_ID/);
assert.equal(calls.length,start);
assert(calls.every(x=>!['DELETE','PATCH'].includes(x.opt.method)));
mode='normal';
const tampered=JSON.parse(stored);tampered.data=Buffer.from('tampered').toString('base64');stored=Buffer.from(JSON.stringify(tampered));
await assert.rejects(unseal(await adapter.readExact(id),{expectedId:id,expectedHash:sha256,validate,equal,unwrapKey:async()=>Buffer.from(wrapped)}),/ARCHIVE_HASH_MISMATCH/);
wrapped.fill(0);
console.log('PASS: OneDrive encrypted archive transport, destination pin, create-only conflict, read-back, token isolation, failure paths');
