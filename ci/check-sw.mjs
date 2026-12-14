// Exercise the actual service worker without browser or network access.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(process.argv[2]||'sw.js','utf8');
const version=source.match(/const CACHE_VERSION = "([^"]+)";/)[1];
const stage=version.endsWith('-STAGING');
const prefix=stage?'tokuhara-kakeibo-staging-':'tokuhara-kakeibo-';
const current=prefix+version,old=prefix+'v2026.12.01.OLD';
const other=stage?'tokuhara-kakeibo-v2026.12.01.OLD':'tokuhara-kakeibo-staging-v2026.12.01.OLD-STAGING';
const scope=stage?'https://stage.invalid/':'https://example.invalid/tokuhara-kakeibo/';
const resolve=p=>new URL(p,scope).href;
const keys=[current,old,other,'another-app','tokuhara-kakeibo-unrelated'];
const setup=({offline=false,failInstall=false,empty=false,httpStatus=200}={})=>{
 const handlers={},trace=[],entries=new Map(),requests=[];
 const cache={async addAll(list){trace.push('addAll');if(failInstall)throw Error('install failed');for(const r of list){assert.equal(r.cache,'reload');entries.set(r.url,new Response('cached:'+r.url));}},async match(url){trace.push('match:'+url);return empty?undefined:entries.get(url);}};
 const ctx=vm.createContext({URL,Request,Response,Set,Promise,
  self:{registration:{scope},addEventListener(n,f){handlers[n]=f;},async skipWaiting(){trace.push('skip');},clients:{async claim(){trace.push('claim');}}},
  caches:{async open(name){assert.equal(name,current);return cache;},async keys(){return keys;},async delete(key){trace.push('delete:'+key);}},
  fetch:async request=>{requests.push(request.url);if(offline)throw Error('offline');return new Response('network',{status:httpStatus});}
 });
 vm.runInContext(source,ctx,{timeout:1000});
 const run=n=>{let p;handlers[n]({waitUntil(v){p=v;}});assert(p);return p;};
 const fetchEvent=(path,init={})=>{let p;handlers.fetch({request:new Request(resolve(path),init),respondWith(v){p=v;}});return p;};
 return {run,fetchEvent,trace,entries,requests};
};
const normal=setup();await normal.run('install');assert.equal(normal.entries.size,18);assert.deepEqual(normal.trace,['addAll','skip']);
await normal.run('activate');assert(normal.trace.includes('delete:'+old));assert.equal(normal.trace.filter(x=>x.startsWith('delete:')).length,1);assert.equal(normal.trace.at(-1),'claim');
for(const url of ['./','index.html','finance-core.mjs','nextphase.html','asset-phase2b.mjs','month-integrity.mjs','receipt-integrity.mjs','split-integrity.mjs','ai-integrity.mjs','export-calendar.mjs','backup-integrity.mjs','personal-recurring.mjs','auth-session.mjs','local-cache.mjs','cloud-read.mjs','cloud-save.mjs','month-cas.mjs','backup-transport.mjs']){
 const p=normal.fetchEvent(url);assert(p);assert.equal(await (await p).text(),'network');
}
for(const [url,init] of [['https://external.invalid/index.html',{}],['../other.html',{}],['index.html?token=synthetic',{}],['unknown.json',{}],['index.html',{method:'POST',body:'synthetic'}],['index.html',{headers:{Authorization:'Bearer synthetic'}}],['finance-core.mjs',{headers:{Range:'bytes=0-1'}}]]){
 assert.equal(normal.fetchEvent(url,init),undefined,'Unrelated request must bypass worker');
}
const off=setup({offline:true});await off.run('install');assert.equal(await (await off.fetchEvent('./')).text(),'cached:'+resolve('index.html'));assert.equal(await (await off.fetchEvent('finance-core.mjs')).text(),'cached:'+resolve('finance-core.mjs'));
assert.equal(await (await off.fetchEvent('ai-integrity.mjs')).text(),'cached:'+resolve('ai-integrity.mjs'));
assert.equal(await (await off.fetchEvent('export-calendar.mjs')).text(),'cached:'+resolve('export-calendar.mjs'));
assert.equal(await (await off.fetchEvent('backup-integrity.mjs')).text(),'cached:'+resolve('backup-integrity.mjs'));
assert.equal(await (await off.fetchEvent('personal-recurring.mjs')).text(),'cached:'+resolve('personal-recurring.mjs'));
assert.equal(await (await off.fetchEvent('auth-session.mjs')).text(),'cached:'+resolve('auth-session.mjs'));
assert.equal(await (await off.fetchEvent('local-cache.mjs')).text(),'cached:'+resolve('local-cache.mjs'));
assert.equal(await (await off.fetchEvent('cloud-read.mjs')).text(),'cached:'+resolve('cloud-read.mjs'));
assert.equal(await (await off.fetchEvent('cloud-save.mjs')).text(),'cached:'+resolve('cloud-save.mjs'));
assert.equal(await (await off.fetchEvent('month-cas.mjs')).text(),'cached:'+resolve('month-cas.mjs'));
assert.equal(await (await off.fetchEvent('backup-transport.mjs')).text(),'cached:'+resolve('backup-transport.mjs'));
const empty=setup({offline:true,empty:true});await assert.rejects(()=>empty.fetchEvent('index.html'),/offline/);
const failed=setup({failInstall:true});await assert.rejects(()=>failed.run('install'),/install failed/);assert(!failed.trace.includes('skip'));
const http=setup({httpStatus:503});await http.run('install');assert.equal((await http.fetchEvent('index.html')).status,503);assert(!http.trace.some(t=>t.startsWith('match:')));
console.log('PASS: static-only service worker scope, owned cache cleanup, install/activation ordering, no dynamic cache writes, offline fallback and HTTP failure handling'+(stage?' (staging)':''));
