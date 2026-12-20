// Public static GETs only. Verify exact deployed bytes and headers; save verified copies for offline browser smoke.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {publicFiles} from './public-files.mjs';
import {stagingOrigin} from './staging-release.mjs';
const [manifestFile,out,commit,legacyFlag]=process.argv.slice(2);
assert(/^[a-f0-9]{40}$/.test(commit||''),'Full expected commit required');
assert(legacyFlag===undefined||legacyFlag==='--inspect-legacy-root','Unexpected flag');
const legacy=legacyFlag==='--inspect-legacy-root';
if(legacy)assert.equal(commit,'f7db7b70a623a6ebc55f9eb9b8bf6ab2be45f761','Legacy finding exception only for the previously verified release');
const m=JSON.parse(fs.readFileSync(manifestFile,'utf8'));
assert.equal(m.origin,stagingOrigin);
assert.equal(m.commit,commit);
assert.deepEqual(Object.keys(m.files).sort(),[...publicFiles].sort());
fs.mkdirSync(out);
let version=null,versioned=false;
for(const name of [...publicFiles,'']){
 const url=stagingOrigin+'/'+name;
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}});
 assert.equal(response.status,200,name);
 const type=response.headers.get('content-type')||'';
 const cache=response.headers.get('cache-control')||'';
 assert(name.endsWith('.mjs')||name.endsWith('.js')?/^(text|application)\/javascript\b/i.test(type):/^text\/html\b/i.test(type),name+' MIME '+type);
 if(!legacy||name)assert(/\bno-store\b/i.test(cache),(name||'/')+' Cache-Control '+cache);
 else if(!/\bno-store\b/i.test(cache))console.log('OPEN FINDING: root Cache-Control '+cache+'; release acceptance remains open');
 const bytes=Buffer.from(await response.arrayBuffer());
 assert(bytes.length<5000000);
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),m.files[name||'index.html'],name+' byte mismatch');
 if(name==='index.html'){const html=bytes.toString('utf8');version=html.match(/window\.APP_VERSION="([^"]+)"/)?.[1];versioned=html.includes('<script type="importmap">');}
 if(name)fs.writeFileSync(path.join(out,name),bytes,{flag:'wx'});
 console.log('PASS: '+(name||'/')+' | '+type+' | '+cache);
}
if(versioned){
 assert(/^v[0-9][0-9A-Za-z.-]*-STAGING$/.test(version||''),'Invalid staging release version');
 for(const name of publicFiles.filter(n=>n.endsWith('.mjs'))){
  const response=await fetch(stagingOrigin+'/'+name+'?v='+version,{redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}});
  assert.equal(response.status,200,name);
  assert(/^(text|application)\/javascript\b/i.test(response.headers.get('content-type')||''),name+' versioned MIME');
  assert(/\bno-store\b/i.test(response.headers.get('cache-control')||''),name+' versioned cache policy');
  const bytes=Buffer.from(await response.arrayBuffer());
  assert(bytes.length<5000000);
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),m.files[name],name+' versioned byte mismatch');
 }
 console.log('PASS: every exact versioned module URL matches the reviewed release');
}
console.log('PASS: all '+publicFiles.length+' public files and root SHA-256/MIME; '+(legacy?'named files no-store; legacy root policy separately reported':'all URLs no-store'));
