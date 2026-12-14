// Regression tests of actual bundled auth and cache helpers. Synthetic data only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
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
assert(calls.length===5,'AI call count changed; review');
for(const m of calls)assert(html.slice(m.index,m.index+120).includes('headers:await getAiHeaders()'),'AI auth helper bypass');
assert(html.includes('ReCaptchaEnterpriseProvider(')&&html.includes('isTokenAutoRefreshEnabled: true'));
const cache=extract('function tokLocalCacheKey(t){','// DATAFIX5:');
function storage(entries){
  const data=new Map(Object.entries(entries));
  return {get length(){return data.size},key:i=>[...data.keys()][i]??null,removeItem:k=>data.delete(k),getItem:k=>data.get(k)??null};
}
let active={uid:'user-A'};
const localStorage=storage({fb_old:'synthetic',fb2_userA_key:'synthetic',fb2_userB_key:'synthetic',tokuhara_pre_restore_backup:'synthetic',theme:'dark'});
const sessionStorage=storage({tokuhara_pre_restore_backup:'synthetic',unrelated:'keep'});
const ctx=vm.createContext({ac:()=>({auth:{currentUser:active}}),localStorage,sessionStorage});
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
