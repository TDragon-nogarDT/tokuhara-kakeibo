// Generate source release metadata after reviewed edits. Does not deploy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {publicFiles} from './public-files.mjs';
import {replaceImportMap,replaceShellIntegrity,sri,verifyReleaseShell} from './release-shell.mjs';

const [root,version]=process.argv.slice(2);
assert(root&&/^v[0-9][0-9A-Za-z.-]*$/.test(version||'')&&!version.endsWith('-STAGING'),
 'Usage: node ci/prepare-release-shell.mjs ROOT NEW_SOURCE_VERSION');
const files=Object.fromEntries(publicFiles.map(n=>[n,fs.readFileSync(path.join(root,n),'utf8')]));
for(const [n,s] of Object.entries(files))assert(!s.includes('\r'),'LF required: '+n);
const old=files['index.html'].match(/window\.APP_VERSION="([^"]+)"/)?.[1];
assert(old&&!old.endsWith('-STAGING')&&files['sw.js'].includes('const CACHE_VERSION = "'+old+'";'),'Source version mismatch');
let html=files['index.html'].replace('window.APP_VERSION="'+old+'"','window.APP_VERSION="'+version+'"');
html=replaceImportMap(html,files,version);
const hashes=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
assert.deepEqual(hashes.map(m=>m[1]),['','',' type="importmap"',' type="module"',' type="module" crossorigin'],'Script layout changed');
const csp=html.match(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/i);
assert(csp,'CSP missing');
const directive=csp[0].match(/script-src\s+[^;]+/);
assert(directive&&[...directive[0].matchAll(/'sha256-[A-Za-z0-9+/=]+'/g)].length===hashes.length+1&&directive[0].includes("'sha256-chrIRsLxxPsXjLQNBqWzzh1alNAhgTF1FA8GlRaGVNQ='") ,'Unexpected CSP script hashes');
const updated=directive[0].replace(/\s+'sha256-[A-Za-z0-9+/=]+'/g,'')+' '+hashes.map(m=>"'"+sri(m[2])+"'").join(' ')+" 'sha256-chrIRsLxxPsXjLQNBqWzzh1alNAhgTF1FA8GlRaGVNQ='";
html=html.replace(csp[0],()=>csp[0].replace(directive[0],()=>updated));
const sw=files['sw.js'].replace('const CACHE_VERSION = "'+old+'";','const CACHE_VERSION = "'+version+'";');
const candidate={...files,'index.html':html};
candidate['sw.js']=replaceShellIntegrity(sw,candidate);
verifyReleaseShell(candidate,version);
assert.notEqual(version,old,'New release must have a unique version; never change the bytes of a published version');
fs.writeFileSync(path.join(root,'index.html'),candidate['index.html']);
fs.writeFileSync(path.join(root,'sw.js'),candidate['sw.js']);
console.log('Generated and verified metadata for '+version+'; run source/staging CI before approval. NOT DEPLOYED.');
