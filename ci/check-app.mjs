import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=process.argv[2]||'.';
const names=['index.html','sw.js','finance-core.mjs','asset-phase2b.mjs','month-integrity.mjs','receipt-integrity.mjs','split-integrity.mjs','ai-integrity.mjs','export-calendar.mjs','backup-integrity.mjs','personal-recurring.mjs','auth-session.mjs','local-cache.mjs','cloud-read.mjs','cloud-save.mjs','month-cas.mjs','backup-transport.mjs','nextphase.html'];
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kakeibo-ci-'));
try{
 for(const name of names){
  const file=path.resolve(root,name),s=fs.readFileSync(file,'utf8');
  assert(!s.includes('\r'),name+' must use LF');
  if(name.endsWith('.mjs')||name.endsWith('.js'))execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
  if(name.endsWith('.html')){
   const scripts=[...s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
   for(const [i,m] of scripts.entries()){
    if(/\bsrc\s*=/.test(m[1]))continue;
    const f=path.join(temp,name+'-'+i+(m[1].includes('module')?'.mjs':'.js'));
    fs.writeFileSync(f,m[2]);execFileSync(process.execPath,['--check',f],{stdio:'inherit'});
    if(name==='index.html')assert(s.includes("'sha256-"+crypto.createHash('sha256').update(m[2]).digest('base64')+"'"),'CSP hash mismatch');
   }
  }
 }
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 const v=html.match(/window\.APP_VERSION\s*=\s*"([^"]+)"/)?.[1];
 assert(v&&v===sw.match(/const CACHE_VERSION\s*=\s*"([^"]+)"/)?.[1],'Version mismatch');
 console.log('PASS: 18 files, LF, JavaScript syntax, inline CSP hashes, app/cache version '+v);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
