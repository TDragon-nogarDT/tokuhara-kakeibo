// Regression tests of actual bundled auth and cache helpers. Synthetic data only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const file=process.argv[2]||'index.html';
const html=fs.readFileSync(file,'utf8');
const {cacheKeyForAuth,clearSensitiveCache}=await import(pathToFileURL(path.resolve(path.dirname(file),'local-cache.mjs')).href);
const {createAuthSession}=await import(pathToFileURL(path.resolve(path.dirname(file),'auth-session.mjs')).href);
assert.equal(html.split('import { createAuthSession } from "./auth-session.mjs";').length,2);
assert.equal(html.split('import { tkValidateAiFile, tkAiCategoryMap, tkAiFileMediaType, tkAiReadErrorMessage } from "./ai-integrity.mjs";').length,2);
assert(!html.includes('function tkValidateAiFile(')&&!html.includes('function tkAiCategoryMap('));
const {tkValidateAiFile,tkAiCategoryMap}=await import(pathToFileURL(path.resolve(path.dirname(file),'ai-integrity.mjs')).href);
const staging=/window\.APP_VERSION="[^"]+-STAGING"/.test(html);
function extract(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  assert(a>=0&&b>a&&html.indexOf(start,a+1)===-1,'Helper changed; review test: '+start);
  return html.slice(a,b);
}
const source=extract('async function getAuthTok(){','function Y$(){');
async function call(name,{user=null,service=null,ready=null}={}){
  const ctx=vm.createContext({ac:()=>({auth:{currentUser:user}}),window:{__tokuharaAppCheckInternal:service,__tokuharaAppCheckReady:ready}});
  return vm.runInContext(source+';'+name+'()',ctx,{timeout:1000});
}
const user={getIdToken:async()=> 'synthetic-id'};
const service={getToken:async(force)=>{assert.equal(force,false);return {token:'synthetic-appcheck'}}};
assert.equal(await call('getAuthTok'),null);
assert.equal(await call('getAuthTok',{user}),'synthetic-id');
assert.equal(await call('getAuthTok',{user:{getIdToken:async()=>{throw Error('auth failure')}}}),null);
assert.equal(await call('getAppCheckTok'),null);
assert.equal(await call('getAppCheckTok',{service}),'synthetic-appcheck');
assert.equal(await call('getAppCheckTok',{ready:Promise.resolve(service)}),'synthetic-appcheck');
assert.equal(await call('getAppCheckTok',{service:{getToken:async()=>({})}}),null);
assert.equal(await call('getAppCheckTok',{service:{getToken:async()=>{throw Error('App Check failure')}}}),null);
if(staging){
  await assert.rejects(()=>call('getAiHeaders',{user,service}),/検証環境ではAI解析を無効/);
  assert(html.includes('const AI_PROXY_URL="https://staging-ai-disabled.invalid/forbidden"'));
}else{
  const headers=await call('getAiHeaders',{user,service});
  assert.equal(headers.Authorization,'Bearer synthetic-id');
  assert.equal(headers['X-Firebase-AppCheck'],'synthetic-appcheck');
  assert.equal(headers['Content-Type'],'application/json');
  for(const options of [{},{user},{service},{user,service:{getToken:async()=>({})}}])
    await assert.rejects(()=>call('getAiHeaders',options),/AI認証情報/);
}
const calls=[...html.matchAll(/fetch\(AI_PROXY_URL,\{/g)];
assert.equal(calls.length,1,'AI network entry point must remain centralized');
assert.equal([...html.matchAll(/await tkAiRequest\(/g)].length,5,'AI feature count changed; review');
assert(source.includes('const headers=await getAiHeaders();')&&source.includes('fetch(AI_PROXY_URL,{method:"POST",headers,'));
assert.equal([...html.matchAll(/await qh\("店名と品目名をAIに送信して大分類・詳細分類を提案します。"/g)].length,2);
assert.equal([...html.matchAll(/tkValidateAiFile\(file\);mediaType=await tkAiFileMediaType\(file\)\}catch/g)].length,2);
const sessionSource=extract('// Authentication boundary:','function tkWriteBaselineKey(key)');
const validReply={type:'message',content:[{type:'text',text:'synthetic response'}],stop_reason:'end_turn'};
function aiSetup({enabled=true,switchAt=null,reply=validReply,status=200,missingApp=false}={}){
 let active={uid:'A',getIdToken:async()=>{if(switchAt==='id')active={uid:'B'};return 'synthetic-id';}};
 let on=enabled;const requests=[];
 const ctx=vm.createContext({
   createAuthSession,ac:()=>({auth:{currentUser:active}}),tkCloudBaselines:new Map(),clearSensitiveLocalCache(){},
   window:{__tokuharaAppCheckInternal:{getToken:async()=>{if(switchAt==='app')active={uid:'B'};if(switchAt==='off')on=false;return missingApp?{}:{token:'synthetic-appcheck'};}}},
   tkValidateAiFile,tkAiCategoryMap,
   Ka:()=>on,AI_PROXY_URL:'https://synthetic.invalid',
   fetch:async(url,options)=>{requests.push({url,options});if(switchAt==='fetch')active={uid:'B'};
      return {ok:status===200,status,json:async()=>{if(switchAt==='body')active={uid:'B'};if(switchAt==='off-body')on=false;return reply;}};}
 });
 vm.runInContext(sessionSource+source,ctx);vm.runInContext('tkObserveAuthSession(ac().auth.currentUser)',ctx);
 return {requests,run:expr=>vm.runInContext(expr,ctx,{timeout:1000})};
}
const expr='tkAiRequest({messages:[{role:"user",content:"synthetic"}]})';
if(staging){
 const t=aiSetup();await assert.rejects(()=>t.run(expr),/検証環境ではAI解析を無効/);assert.equal(t.requests.length,0);
}else{
 const t=aiSetup();assert.equal((await t.run(expr)).content[0].text,'synthetic response');
 assert.equal(t.requests.length,1);assert.equal(t.requests[0].options.cache,'no-store');
 assert.equal(t.requests[0].options.headers.Authorization,'Bearer synthetic-id');assert.equal(t.requests[0].options.headers['X-Firebase-AppCheck'],'synthetic-appcheck');
 for(const opts of [{enabled:false},{missingApp:true},{switchAt:'id'},{switchAt:'app'},{switchAt:'off'}]){
  const bad=aiSetup(opts);await assert.rejects(()=>bad.run(expr));assert.equal(bad.requests.length,0);
 }
 const fail400=aiSetup({status:400,reply:{type:'error',error:{type:'invalid_request_error',message:'Your credit balance is too low. PRIVATE'}}});
 await assert.rejects(()=>fail400.run(expr),err=>err.tkAiReason==='billing'&&!err.message.includes('PRIVATE'));assert.equal(fail400.requests.length,1);
 for(const opts of [{status:400,switchAt:'body'},{status:400,switchAt:'off-body'}]){
  const bad=aiSetup(opts);await assert.rejects(()=>bad.run(expr),err=>!err.tkAiReason);assert.equal(bad.requests.length,1);
 }
 for(const opts of [{switchAt:'fetch'},{switchAt:'body'},{switchAt:'off-body'},{status:401},{status:429},{reply:null},{reply:{type:'error'}},{reply:{content:[{type:'text',text:''}]}},{reply:{content:[{type:'image'}]}},{reply:{...validReply,stop_reason:'max_tokens'}}]){
  const bad=aiSetup(opts);await assert.rejects(()=>bad.run(expr));assert.equal(bad.requests.length,1);
 }
}
// Monthly insight special-expense records must not export free-text names or memos.
const start=html.indexOf('spList=vg.filter(tt=>tt.special).flatMap(');
const end=html.indexOf(',sa={};',start);
assert(start>=0&&end>start&&html.indexOf('spList=vg.filter(tt=>tt.special).flatMap(',start+1)===-1);
const expression=html.slice(start+'spList='.length,end);
const {expenseCategoryParts}=await import(new URL("../finance-core.mjs",import.meta.url));
const anonymized=vm.runInNewContext(expression,{vg:[{special:true,name:'PRIVATE_NAME',memo:'PRIVATE_MEMO',category:'food',total:123},{special:false,name:'PRIVATE_NORMAL',category:'food',total:999}],xu:k=>k,expenseCategoryParts});
assert.deepEqual(JSON.parse(JSON.stringify(anonymized)),[{カテゴリ:'food',合計:123}]);
assert(!JSON.stringify(anonymized).includes('PRIVATE'));
const validators=aiSetup();
for(const type of ['image/jpeg','image/png','image/gif','image/webp','application/pdf'])assert.doesNotThrow(()=>validators.run('tkValidateAiFile('+JSON.stringify({type,size:14*1024*1024})+')'));
for(const file of [{type:'image/svg+xml',size:1},{type:'image/jpeg',size:0},{type:'application/pdf',size:14*1024*1024+1},{}])assert.throws(()=>validators.run('tkValidateAiFile('+JSON.stringify(file)+')'));
assert.equal(validators.run('tkAiCategoryMap([{i:1,c:"food"}],2,["food"])[1]'),'food');
for(const entries of [{},[{i:0,c:'food'}],[{i:3,c:'food'}],[{i:'1',c:'food'}],[{i:1,c:'unknown'}],[{i:1,c:'food'},{i:1,c:'food'}]])assert.throws(()=>validators.run('tkAiCategoryMap('+JSON.stringify(entries)+',2,["food"])'));

assert(html.includes('ReCaptchaEnterpriseProvider(')&&html.includes('isTokenAutoRefreshEnabled: true'));
const cache=extract('function tokLocalCacheKey(t){','// DATAFIX5:');
function storage(entries){
  const data=new Map(Object.entries(entries));
  return {get length(){return data.size},key:i=>[...data.keys()][i]??null,removeItem:k=>data.delete(k),getItem:k=>data.get(k)??null};
}
let active={uid:'user-A'};
const localStorage=storage({fb_old:'synthetic',fb2_userA_key:'synthetic',fb2_userB_key:'synthetic',tokuhara_pre_restore_backup:'synthetic',theme:'dark'});
const sessionStorage=storage({tokuhara_pre_restore_backup:'synthetic',unrelated:'keep'});
const ctx=vm.createContext({cacheKeyForAuth,clearSensitiveCache,ac:()=>({auth:{currentUser:active}}),localStorage,sessionStorage});
vm.runInContext(cache,ctx,{timeout:1000});
assert.equal(vm.runInContext('tokLocalCacheKey("key")',ctx),'fb2_user-A_key');
active={uid:'user-B'};
assert.equal(vm.runInContext('tokLocalCacheKey("key")',ctx),'fb2_user-B_key');
active=null;
assert.equal(vm.runInContext('tokLocalCacheKey("key")',ctx),null);
vm.runInContext('clearSensitiveLocalCache()',ctx,{timeout:1000});
assert.equal(localStorage.length,1);assert.equal(localStorage.getItem('theme'),'dark');
assert.equal(sessionStorage.length,1);assert.equal(sessionStorage.getItem('unrelated'),'keep');
console.log('PASS: actual bundled client auth, App Check, AI paths, UID cache isolation and cleanup'+(staging?' (staging AI disabled)':''));
