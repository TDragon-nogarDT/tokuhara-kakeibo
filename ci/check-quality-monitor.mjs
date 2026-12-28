import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {publicManifest,monitorPublicRelease} from './quality-monitor.mjs';
const root=process.argv[2]||'.',manifest=publicManifest(root);
assert.equal(Object.keys(manifest).length,25);assert.deepEqual(manifest[''],manifest['index.html']);
let peak=0,active=0,requests=0,waits=0,phase=0;
const messages=[];
const fetchImpl=async(url,options)=>{
 const u=new URL(url);assert.equal(u.origin,'https://tdragon-nogardt.github.io');assert(u.pathname.startsWith('/tokuhara-kakeibo/'));assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');assert.equal(Object.keys(options.headers).length,2);
 const name=u.pathname.slice('/tokuhara-kakeibo/'.length);assert(Object.hasOwn(manifest,name));requests++;active++;peak=Math.max(peak,active);await Promise.resolve();active--;
 const bytes=fs.readFileSync(path.join(root,name||'index.html'));
 if(phase===1&&name==='sw.js')return new Response(Buffer.from('different'),{status:200});
 if(phase===2&&name==='')return new Response(null,{status:302,headers:{Location:'https://untrusted.invalid/'}});
 if(phase===3&&name==='cloud-read.mjs')return new Response(bytes,{status:200,headers:{'Content-Length':'9000000'}});
 if(phase===4&&name==='index.html'){const changed=Buffer.from(bytes);changed[0]^=1;return new Response(changed,{status:200});}
 return new Response(bytes,{status:200});
};
const run=(attempts=1)=>monitorPublicRelease(root,{fetchImpl,attempts,wait:async()=>{waits++;phase=0;},log:m=>messages.push(m),stamp:()=>123});
assert.equal((await run()).ok,true);assert.equal(requests,25);assert.equal(peak,4);
phase=1;assert.equal((await run()).results['sw.js'],'SIZE');
phase=2;assert.equal((await run()).results[''],'HTTP_OR_REDIRECT');
phase=3;assert.equal((await run()).results['cloud-read.mjs'],'SIZE');
phase=4;assert.equal((await run()).results['index.html'],'HASH');
phase=1;const before=requests;assert.equal((await run(3)).ok,true);assert.equal(requests-before,50);assert.equal(waits,1);
assert(messages.every(m=>!m.includes('different')&&!m.includes('untrusted.invalid')));
console.log('PASS: exact root/24 static file hashes, bounded requests, redirects and wrong bytes rejected, full retry, no response body logs');
