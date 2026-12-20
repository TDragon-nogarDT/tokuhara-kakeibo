// Build the synthetic-only smoke page into an isolated directory. Never deploy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'..');
const destination=process.argv[2];
assert(destination,'Provide a new output directory');
const out=path.resolve(destination);
assert(!fs.existsSync(out),'Output must not exist');
const mapping={
 'index.html':'ci/check-browser-mobile-folder.html',
 'ci/check-browser-mobile-folder.mjs':'ci/check-browser-mobile-folder.mjs',
 'ci/browser-local-backup.mjs':'onesync-crypto.mjs',
 'ci/browser-mobile-backup.mjs':'ci/browser-mobile-backup.mjs',
 'backup-integrity.mjs':'backup-integrity.mjs'
};
const files={};
for(const [name,source] of Object.entries(mapping)){
 const sourcePath=path.join(root,source);
 assert(fs.lstatSync(sourcePath).isFile(),'Expected regular source file');
 let contents=fs.readFileSync(sourcePath,'utf8');
 assert(!contents.includes('\r'),'LF required');
 assert(!/firebaseio\.com|firebaseapp\.com|firebasedatabase\.app|graph\.microsoft\.com|workers\.dev|AIza[\w-]{35}/i.test(contents),'Live service reference');
 if(name==='ci/browser-local-backup.mjs')contents=contents.replace("from './backup-integrity.mjs'","from '../backup-integrity.mjs'");
 if(name==='index.html'){
  const anchor='src="./check-browser-mobile-folder.mjs"';
  assert(contents.split(anchor).length===2,'Review script path');
  contents=contents.replace(anchor,'src="./ci/check-browser-mobile-folder.mjs"');
  assert(contents.includes("connect-src 'none'")&&contents.includes("default-src 'none'"),'Network isolation required');
 }
 files[name]=contents;
}
fs.mkdirSync(out,{recursive:false});
fs.mkdirSync(path.join(out,'ci'));
for(const [name,contents] of Object.entries(files))fs.writeFileSync(path.join(out,name),contents,{flag:'wx'});
console.log(JSON.stringify(Object.fromEntries(Object.entries(files).map(([name,contents])=>[name,crypto.createHash('sha256').update(contents).digest('hex')])),null,2));
console.log('PASS: isolated five-file synthetic OneSync smoke; no production or staging app files; NOT DEPLOYED');
