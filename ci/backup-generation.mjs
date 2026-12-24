// Server-side backup primitives. No network, persistent credentials, real data or cloud write endpoints.
import {randomBytes,randomUUID,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>JSON.stringify(Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))));
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const require=(cond,code)=>{if(!cond)throw Error(code)};
const schema=(data,validate)=>{try{validate(data)}catch{throw Error('INVALID_SCHEMA')}};
const MAX_BYTES=32*1024*1024; // bounded fixture and production candidate, review before increasing
function parse(bytes){
 require(Buffer.isBuffer(bytes)&&bytes.length<=MAX_BYTES,'SIZE_LIMIT');
 try{return JSON.parse(bytes.toString('utf8'))}catch{throw Error('INVALID_JSON')}
}
export function nativeHousehold(bytes,{capturedAt,validate}){
 require(iso(capturedAt),'INVALID_CAPTURE_TIME');
 require(Buffer.isBuffer(bytes)&&bytes.length<=MAX_BYTES,'SIZE_LIMIT');
 let decoded=bytes;
 if(bytes[0]===31&&bytes[1]===139){try{decoded=gunzipSync(bytes,{maxOutputLength:MAX_BYTES})}catch{throw Error('INVALID_GZIP')}}
 const family=parse(decoded)?.households?.tokuhara_family_v1;
 const data=family?.data;
 const isHistoryKey=k=>/^tokuhara-payroll-(annual|detail)-ledger-/.test(k);
 const epoch=data?._write_epoch_v1,index=family?.payroll_history_anchor_v1??{};
 if(epoch!==undefined||Object.keys(data??{}).some(isHistoryKey)||family?.payroll_history_anchor_v1!==undefined){
  require(Number.isSafeInteger(epoch)&&epoch>=0&&object(index),'INVALID_HISTORY_INDEX');
  const keys=Object.keys(data).filter(isHistoryKey).sort();
  require(JSON.stringify(keys)===JSON.stringify(Object.keys(index).sort()),'HISTORY_INDEX_MISMATCH');
  for(const key of keys){const item=index[key];require(object(item)&&Object.keys(item).length===2&&Number.isSafeInteger(item.generation)&&item.generation>=1&&item.generation<=epoch&&typeof data[key]==='string'&&item.digest===hash(data[key]),'HISTORY_DIGEST_MISMATCH');}
 }
 require(object(data),'HOUSEHOLD_MISSING');
 const {_diagnostic_ping_v1:ignored,_write_epoch_v1:ignoredEpoch,...household}=data;
 schema(household,validate);
 return {schemaVersion:1,_version:2,_date:capturedAt,...household};
}
export function manifest(backup,validate){
 require(object(backup)&&backup.schemaVersion===1&&backup._version===2&&iso(backup._date),'INVALID_HEADER');
 const {schemaVersion,_version,_date,...data}=backup;
 schema(data,validate); // unknown metadata (including incomplete flags) must fail
 const counts={};
 for(const [key,value] of Object.entries(data)){
  if(key.startsWith('tokuhara-month-'))counts[key]=JSON.parse(value).variableExpenses.length;
  if(key.startsWith('personal_'))counts[key]=JSON.parse(value).expenses.length;
 }
 return {capturedAt:_date,keys:Object.keys(data).sort(),counts,sha256:hash(canonical(backup))};
}
export function assess(previous,next){
 if(!previous)return ['INITIAL_BASELINE_REVIEW'];
 const reasons=[];
 if(Date.parse(next.capturedAt)<=Date.parse(previous.capturedAt))reasons.push('STALE_CAPTURE');
 if(previous.keys.some(k=>!next.keys.includes(k)))reasons.push('MISSING_KEY');
 if(next.keys.some(k=>!previous.keys.includes(k)&&!(/^(tokuhara-month-\d{4}-(0[1-9]|1[0-2])-v2|personal_\d{4}-(0[1-9]|1[0-2])_(tocchan|sae)|tokuhara-asset-\d{4}-(0[1-9]|1[0-2])-v1)$/.test(k))))reasons.push('NEW_KEY_REVIEW');
 // Flag large declines per period, not ordinary small edits or deletions.
 if(Object.entries(previous.counts).some(([key,old])=>{const n=next.counts[key];return n!==undefined&&(old-n>=10||(old-n>=3&&n<old*0.9))}))reasons.push('ROW_DROP');
 return reasons;
}
// Key wrapping is delegated to a KMS adapter; the DEK is random per generation and never persisted plaintext.
export async function seal(backup,{validate,wrapKey,id=randomUUID()}){
 require(/^[0-9a-f-]{36}$/.test(id),'INVALID_ID');
 const meta=manifest(backup,validate),payload=Buffer.from(JSON.stringify({backup,manifest:meta}));
 require(payload.length<=MAX_BYTES,'SIZE_LIMIT');
 const key=randomBytes(32),iv=randomBytes(12);
 try{
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from('tk-backup-v1:'+id));
  const ciphertext=Buffer.concat([cipher.update(payload),cipher.final()]);
  const wrapped=await wrapKey(key);
  require(Buffer.isBuffer(wrapped)&&wrapped.length>0&&wrapped.length<65536,'WRAP_FAILED');
  const envelope=Buffer.from(JSON.stringify({v:1,id,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),key:wrapped.toString('base64'),data:ciphertext.toString('base64')}));
  require(envelope.length<=MAX_BYTES,'SIZE_LIMIT');
  return {id,bytes:envelope,sha256:hash(envelope)};
 }finally{key.fill(0);payload.fill(0)}
}
export async function unseal(bytes,{expectedId,expectedHash,validate,unwrapKey,equal}){
 require(Buffer.isBuffer(bytes)&&bytes.length<=MAX_BYTES&&hash(bytes)===expectedHash,'ARCHIVE_HASH_MISMATCH');
 const e=parse(bytes);
 require(e?.v===1&&e.id===expectedId&&/^[0-9a-f-]{36}$/.test(e.id),'INVALID_ENVELOPE');
 require(['iv','tag','key','data'].every(k=>typeof e[k]==='string'),'INVALID_ENVELOPE');
 const iv=Buffer.from(e.iv,'base64'),tag=Buffer.from(e.tag,'base64'),wrapped=Buffer.from(e.key,'base64');
 require(iv.length===12&&tag.length===16&&wrapped.length>0&&wrapped.length<65536,'INVALID_ENVELOPE');
 const key=await unwrapKey(wrapped);
 require(Buffer.isBuffer(key)&&key.length===32,'UNWRAP_FAILED');
 let plain;
 try{
  const decipher=createDecipheriv('aes-256-gcm',key,iv);
  decipher.setAAD(Buffer.from('tk-backup-v1:'+expectedId));decipher.setAuthTag(tag);
  plain=Buffer.concat([decipher.update(Buffer.from(e.data,'base64')),decipher.final()]);
  const payload=parse(plain);
  require(equal(payload.manifest,manifest(payload.backup,validate)),'MANIFEST_MISMATCH');
  return payload;
 }catch{throw Error('DECRYPT_OR_VALIDATION_FAILED')}finally{key.fill(0);plain?.fill(0)}
}
// Writer and verifier must be separate identities in deployment. createOnly must use a generation-match-zero precondition.
export async function writeCandidate(backup,{validate,wrapKey,createOnly}){
 const sealed=await seal(backup,{validate,wrapKey});
 await createOnly(sealed.id,sealed.bytes);
 return {id:sealed.id,sha256:sealed.sha256};
}
export async function verifyCandidate(ticket,{previous,readExact,unwrapKey,validate,equal,commitVerified}){
 const bytes=await readExact(ticket.id);
 const payload=await unseal(bytes,{expectedId:ticket.id,expectedHash:ticket.sha256,validate,unwrapKey,equal});
 const reasons=assess(previous,payload.manifest);
 if(reasons.length)return {status:'review',reasons,manifest:payload.manifest}; // private review only; do not publish metadata
 // commitVerified must atomically compare the previously verified generation and create a new marker.
 await commitVerified({id:ticket.id,sha256:ticket.sha256,manifest:payload.manifest},previous);
 return {status:'verified',manifest:payload.manifest};
}
export function backupHealth({lastVerifiedAt,now=new Date(),notificationOk=true}){
 if(!notificationOk)return 'NOTIFICATION_FAILED';
 if(!iso(lastVerifiedAt)||+now-Date.parse(lastVerifiedAt)>26*3600000||+now<Date.parse(lastVerifiedAt))return 'BACKUP_OVERDUE';
 return 'HEALTHY';
}
// Read-only retention plan. Select latest verified generation in each calendar bucket (JST).
// No deletion or expiration is performed; all unverified candidates are separately reviewed.
export function retentionPlan(generations){
 const day=t=>new Date(t).toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
 const week=t=>{const d=new Date(day(t)+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10)};
 const ids=new Set();
 for(const g of generations){require(g&&typeof g.id==='string'&&!ids.has(g.id)&&iso(g.capturedAt),'INVALID_GENERATION');ids.add(g.id)}
 const sorted=generations.filter(g=>g.verified===true).slice().sort((a,b)=>Date.parse(b.capturedAt)-Date.parse(a.capturedAt)||a.id.localeCompare(b.id));
 const keep=new Map(),mark=(n,label,key)=>{
  const periods=new Set();
  for(const g of sorted){const period=key(g.capturedAt);if(periods.has(period))continue;if(periods.size>=n)break;
   periods.add(period);const reasons=keep.get(g.id)||[];reasons.push(label);keep.set(g.id,reasons);}
 };
 mark(30,'daily',day);mark(12,'weekly',week);mark(24,'monthly',t=>day(t).slice(0,7));
 return {keep:[...keep.entries()].map(([id,reasons])=>({id,reasons})),eligibleForReview:sorted.filter(g=>!keep.has(g.id)).map(g=>g.id),unverified:generations.filter(g=>g.verified!==true).map(g=>g.id)};
}
