// Exercise the actual worker without network access, with SRI-aware requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {webcrypto} from 'node:crypto';
import {shellPaths,publicModules} from './public-files.mjs';
import {versionedShellPaths} from './release-shell.mjs';
const source=fs.readFileSync(process.argv[2]||'sw.js','utf8');
const version=source.match(/const CACHE_VERSION = "([^"]+)";/)[1];
const stage=version.endsWith('-STAGING'),suffix=stage?'-STAGING':'';
const prefix=stage?'tokuhara-kakeibo-staging-':'tokuhara-kakeibo-';
const current=prefix+version,oldVersion='v2026.12.19.OLD'+suffix,old=prefix+oldVersion,older=prefix+'v2026.12.01.OLDER'+suffix;
const other=stage?'tokuhara-kakeibo-v2026.12.01.OLD':'tokuhara-kakeibo-staging-v2026.12.01.OLD-STAGING';
const scope=stage?'https://stage.invalid/':'https://example.invalid/tokuhara-kakeibo/';
const resolve=p=>new URL(p,scope).href;
const manifest=JSON.parse(source.match(/^const SHELL_INTEGRITY = (\{[^\n]+\});$/m)[1]);
const paths=versionedShellPaths(version);
const hashesByUrl=new Map(paths.map((p,i)=>[resolve(p),manifest[shellPaths[i]]]));
const sandboxPath=paths.find(p=>p.includes('payroll-sandbox-'));assert(sandboxPath);
const sandboxUrl=resolve(sandboxPath),sandboxBytes=fs.readFileSync(path.join(path.dirname(process.argv[2]||'sw.js'),path.basename(new URL(sandboxUrl).pathname)));
const setup=({offline=false,failInstall=false,empty=false,httpStatus=200}={})=>{
 const handlers={},trace=[],entries=new Map(),requests=[],keys=[older,old,other,'another-app','tokuhara-kakeibo-unrelated'];
 const oldUrl=resolve('finance-core.mjs?v='+oldVersion);
 const oldCache={async match(url){return url===oldUrl?new Response('old release'):undefined;}};
 const cache={async addAll(list){
  trace.push('addAll');if(failInstall)throw Error('integrity failure');
  for(const [i,r] of list.entries()){
   assert.equal(r.cache,'reload');assert.equal(r.credentials,'same-origin');assert.equal(r.integrity,hashesByUrl.get(r.url));
   entries.set(r.url,new Response(r.url===sandboxUrl?sandboxBytes:'cached:'+r.url));
  }
 },async match(url){trace.push('match:'+url);return empty?undefined:entries.get(url)?.clone();}};
 const ctx=vm.createContext({URL,Request,Response,Set,Map,Promise,crypto:webcrypto,btoa,Uint8Array,
  self:{registration:{scope},addEventListener(n,f){handlers[n]=f;},async skipWaiting(){trace.push('skip');},clients:{async claim(){trace.push('claim');}}},
  caches:{async open(name){if(name===old)return oldCache;assert.equal(name,current);if(!keys.includes(name))keys.push(name);return cache;},async keys(){return [...keys];},async delete(key){trace.push('delete:'+key);keys.splice(keys.indexOf(key),1);}},
  fetch:async request=>{requests.push(request);if(offline)throw Error('offline');return new Response('network',{status:httpStatus});}
 });
 vm.runInContext(source,ctx,{timeout:1000});
 const run=n=>{let p;handlers[n]({waitUntil(v){p=v;}});assert(p);return p;};
 const fetchEvent=(path,init={})=>{let p;handlers.fetch({request:new Request(resolve(path),init),respondWith(v){p=v;}});return p;};
 const versionQuery=()=>{let response;handlers.message({data:{type:'TK_SHELL_VERSION'},source:{postMessage(x){response=x;}}});return response;};
 return {run,fetchEvent,trace,entries,requests,versionQuery,keys};
};
const normal=setup();await normal.run('install');assert.equal(normal.entries.size,paths.length);assert.deepEqual(normal.trace,['addAll','skip']);
await normal.run('activate');assert(normal.trace.includes('delete:'+older));assert.equal(normal.trace.filter(x=>x.startsWith('delete:')).length,1);assert(normal.keys.includes(old)&&normal.keys.includes(other));assert.equal(normal.trace.at(-1),'claim');
assert.equal(normal.versionQuery().version,version);
for(const url of paths){const p=normal.fetchEvent(url);assert(p);if(resolve(url)===sandboxUrl)assert.deepEqual(Buffer.from(await (await p).arrayBuffer()),sandboxBytes);else assert.equal(await (await p).text(),'cached:'+resolve(url));}
assert.equal(normal.requests.length,0,'Warm shell must not re-fetch static bytes');
normal.entries.set(sandboxUrl,new Response('tampered'));assert.equal((await normal.fetchEvent(sandboxPath)).status,503);assert.equal(normal.requests.length,0,'Tampered sandbox must not be served or silently re-fetched');
for(const [url,init] of [['https://external.invalid/index.html',{}],['../other.html',{}],['index.html?token=synthetic',{}],['unknown.json',{}],['index.html',{method:'POST',body:'synthetic'}],['index.html',{headers:{Authorization:'Bearer synthetic'}}],['finance-core.mjs?v='+version,{headers:{Range:'bytes=0-1'}}],['finance-core.mjs',{}],['finance-core.mjs?v='+version+'&other=1',{}]]){
 assert.equal(normal.fetchEvent(url,init),undefined,'Unrelated request must bypass worker');
}
assert.equal(await (await normal.fetchEvent('finance-core.mjs?v='+oldVersion)).text(),'old release');
assert.equal((await normal.fetchEvent('finance-core.mjs?v=v2026.12.02.MISSING'+suffix)).status,503);
assert.equal(normal.requests.length,0,'Old version must never be fetched from current server');
const off=setup({offline:true});await off.run('install');assert.equal(await (await off.fetchEvent('./')).text(),'cached:'+resolve('./'));
for(const name of publicModules)assert.equal(await (await off.fetchEvent(name+'?v='+version)).text(),'cached:'+resolve(name+'?v='+version));
const empty=setup({offline:true,empty:true});await empty.run('install');assert.equal((await empty.fetchEvent('index.html')).status,503);
const failed=setup({failInstall:true});await assert.rejects(()=>failed.run('install'),/integrity failure/);assert(!failed.trace.includes('skip'));assert(!failed.keys.includes(current));assert(failed.keys.includes(old));
const http=setup({httpStatus:503,empty:true});await http.run('install');assert.equal((await http.fetchEvent('index.html')).status,503);assert.equal(http.requests[0].integrity,manifest['./index.html']);
console.log('PASS: exact versioned static shell, checksum-bound installation, prior release retention, zero warm shell fetches, failed installation isolation and safe old-version handling'+(stage?' (staging)':''));
