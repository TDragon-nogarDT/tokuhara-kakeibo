// CLI: manifest, check or verify. Only verify performs public, read-only HTTP GETs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createManifest,verifyLocal,verifyPublished} from './staging-release.mjs';
const [mode,build,file,commit]=process.argv.slice(2);
assert(build&&file&&commit&&['manifest','check','verify'].includes(mode),'Usage: staging-release-cli.mjs manifest|check|verify BUILD MANIFEST COMMIT');
if(mode==='manifest'){
 const manifest=createManifest(build,commit);
 fs.writeFileSync(file,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 console.log('PASS: '+Object.keys(manifest.files).length+' reviewed Hosting files, pinned SHA-256 manifest');
}else{
 const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
 verifyLocal(build,manifest,commit,{postDeploy:mode==='verify'});
 if(mode==='verify'){
  await verifyPublished(build,manifest,commit,{
   download:url=>execFileSync('curl',['--fail','--silent','--show-error','--proto','=https','--max-time','20','--max-filesize','5000000',url],{maxBuffer:5000000,stdio:['ignore','pipe','pipe']}),
   delay:()=>new Promise(resolve=>setTimeout(resolve,3000))
  });
  console.log('Verified staging deployment: '+commit);
 }else console.log('PASS: manifest, local bytes and Hosting-only destination unchanged');
}
