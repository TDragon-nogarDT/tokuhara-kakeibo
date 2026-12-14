// Exercise shipped cache operations with synthetic Storage; no browser or network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const m=await import(pathToFileURL(path.resolve(root,'local-cache.mjs')).href);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html.split('import { cacheKeyForAuth, clearSensitiveCache, writeVerifiedCache, readCachedValue, writeMonthCache, clearRestoredCache } from "./local-cache.mjs";').length,2);
assert.equal(html.split('writeVerifiedCache(()=>localStorage,localKey,key,value)').length,3);
assert(html.includes('readCache:localKey=>readCachedValue(()=>localStorage,localKey)'));
assert(html.includes('writeMonthCache(()=>localStorage,cacheKey,encoded);'));
assert(html.includes('clearCache:()=>clearRestoredCache(()=>localStorage)'));
const transport=fs.readFileSync(path.join(root,'backup-transport.mjs'),'utf8');
assert(transport.includes('tkCloudBaselines.clear();\n clearCache();'));
function storage(entries){
 const data=new Map(Object.entries(entries)),ops=[];
 return {data,ops,get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem(k,v){ops.push(['set',k,v]);data.set(k,v)},removeItem(k){ops.push(['remove',k]);data.delete(k)}};
}
let user={uid:'A'};
const auth=()=>({auth:{currentUser:user}});
assert.equal(m.cacheKeyForAuth(auth,'key'),'fb2_A_key');
user={uid:'B'};assert.equal(m.cacheKeyForAuth(auth,'key'),'fb2_B_key');
user=null;assert.equal(m.cacheKeyForAuth(auth,'key'),null);
assert.equal(m.cacheKeyForAuth(()=>null,'key'),null);
const local=storage({fb_key:'legacy',fb2_A_key:'A',fb2_B_key:'B',theme:'dark',tokuhara_pre_restore_backup:'old'});
const session=storage({tokuhara_pre_restore_backup:'recovery',unrelated:'keep'});
assert.equal(m.readCachedValue(()=>local,'fb2_A_key'),'A');
assert.equal(m.readCachedValue(()=>local,'fb2_B_key'),'B');
assert.equal(m.readCachedValue(()=>local,'fb2_C_key'),null);
m.writeVerifiedCache(()=>local,'fb2_A_key','key','new');
assert.deepEqual(local.ops,[['set','fb2_A_key','new'],['remove','fb_key']]);
assert.equal(local.data.get('fb2_B_key'),'B');
local.data.set('fb_month','legacy-month');
m.writeMonthCache(()=>local,'fb2_A_month','encoded');
assert.equal(local.data.get('fb_month'),'legacy-month'); // existing month path does not delete legacy
m.clearRestoredCache(()=>local);
assert.deepEqual(Object.fromEntries(local.data),{theme:'dark',tokuhara_pre_restore_backup:'old'});
assert.equal(session.data.get('tokuhara_pre_restore_backup'),'recovery');
local.data.set('fb2_B_key','B');local.data.set('fb_key','legacy');
m.clearSensitiveCache(()=>local,()=>session);
assert.deepEqual(Object.fromEntries(local.data),{theme:'dark'});
assert.deepEqual(Object.fromEntries(session.data),{unrelated:'keep'});
let accesses=0;const denied=()=>{accesses++;throw Error('storage unavailable')};
assert.equal(m.readCachedValue(denied,null),null);
m.writeVerifiedCache(denied,null,'key','value');m.writeMonthCache(denied,null,'value');
assert.equal(accesses,0);
assert.doesNotThrow(()=>m.writeVerifiedCache(denied,'fb2_A_key','key','value'));
assert.doesNotThrow(()=>m.writeMonthCache(denied,'fb2_A_key','value'));
assert.doesNotThrow(()=>m.clearRestoredCache(denied));
assert.throws(()=>m.readCachedValue(denied,'fb2_A_key'),/storage unavailable/); // original read propagates
session.data.set('tokuhara_pre_restore_backup','recovery');
m.clearSensitiveCache(denied,()=>session);
assert(!session.data.has('tokuhara_pre_restore_backup')); // cleanup attempts independently
const quota=storage({fb_key:'legacy'});quota.setItem=()=>{throw Error('quota')};
assert.doesNotThrow(()=>m.writeVerifiedCache(()=>quota,'fb2_A_key','key','new'));
assert.equal(quota.data.get('fb_key'),'legacy');
assert.deepEqual(quota.ops,[]);
console.log('PASS: local cache UID isolation, verified write order, legacy compatibility, restore versus logout cleanup, unavailable storage and quota errors');
