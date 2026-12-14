// Local synthetic tests. No network, Firebase, credentials or deploy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {publicFiles} from './public-files.mjs';
import {stagingOrigin,createManifest,verifyLocal,verifyPublished} from './staging-release.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'staging-release-test-'));
const commit='a'.repeat(40),file=n=>path.join(dir,'public',n);
const site='tokuhara-kakeibo-staging';
try{
 fs.mkdirSync(path.join(dir,'public'));
 for(const name of publicFiles)fs.writeFileSync(file(name),'synthetic '+name);
 const config={hosting:{site,public:'public',ignore:['firebase.json','**/.*','**/node_modules/**'],headers:[{source:'/',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'**/*.html',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'/sw.js',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'**/*.mjs',headers:[{key:'Cache-Control',value:'no-store'}]}]}};
 const configFile=path.join(dir,'firebase.json'),rc=path.join(dir,'.firebaserc');
 fs.writeFileSync(configFile,JSON.stringify(config));fs.writeFileSync(rc,JSON.stringify({projects:{default:site}}));
 // Root policy is required, not merely the explicit index.html policy.
 const oldConfig=structuredClone(config);oldConfig.hosting.headers.shift();
 fs.writeFileSync(configFile,JSON.stringify(oldConfig));assert.throws(()=>createManifest(dir,commit),/Unexpected Hosting configuration/);
 fs.writeFileSync(configFile,JSON.stringify(config));
 const m=createManifest(dir,commit);assert.equal(Object.keys(m.files).length,publicFiles.length);
 verifyLocal(dir,m,commit);
 assert.throws(()=>verifyLocal(dir,m,'b'.repeat(40)));
 assert.throws(()=>createManifest(dir,'main'));
 assert.throws(()=>verifyLocal(dir,{...m,origin:'https://other.invalid'},commit));
 assert.throws(()=>verifyLocal(dir,{...m,files:{...m.files,extra:'0'}},commit));
 fs.writeFileSync(file('extra.txt'),'x');assert.throws(()=>verifyLocal(dir,m,commit));fs.unlinkSync(file('extra.txt'));
 const name=publicFiles.at(-1),original=fs.readFileSync(file(name));
 fs.unlinkSync(file(name));assert.throws(()=>verifyLocal(dir,m,commit));
 fs.symlinkSync(file(publicFiles[0]),file(name));assert.throws(()=>verifyLocal(dir,m,commit));fs.unlinkSync(file(name));
 fs.writeFileSync(file(name),'changed');assert.throws(()=>verifyLocal(dir,m,commit));fs.writeFileSync(file(name),original);
 fs.writeFileSync(configFile,JSON.stringify({...config,database:{rules:'bad'}}));assert.throws(()=>verifyLocal(dir,m,commit));fs.writeFileSync(configFile,JSON.stringify(config));
 fs.writeFileSync(rc,JSON.stringify({projects:{default:'tokuhara-kakeibo'}}));assert.throws(()=>verifyLocal(dir,m,commit));fs.writeFileSync(rc,JSON.stringify({projects:{default:site}}));
 const cliCache=path.join(dir,'.firebase');
 fs.mkdirSync(cliCache);fs.writeFileSync(path.join(cliCache,'hosting.cache'),'synthetic CLI state');
 assert.throws(()=>verifyLocal(dir,m,commit));verifyLocal(dir,m,commit,{postDeploy:true});
 fs.writeFileSync(file('extra.txt'),'x');assert.throws(()=>verifyLocal(dir,m,commit,{postDeploy:true}));fs.unlinkSync(file('extra.txt'));
 fs.rmSync(cliCache,{recursive:true});fs.symlinkSync(path.join(dir,'public'),cliCache);assert.throws(()=>verifyLocal(dir,m,commit,{postDeploy:true}));fs.unlinkSync(cliCache);
 fs.writeFileSync(cliCache,'bad');assert.throws(()=>verifyLocal(dir,m,commit,{postDeploy:true}));fs.unlinkSync(cliCache);
 fs.mkdirSync(cliCache);
 let requests=[];
 const download=async url=>{
  const u=new URL(url);assert.equal(u.origin,stagingOrigin);assert.equal(u.searchParams.get('verify'),commit+'-1');
  const n=u.pathname.slice(1);requests.push(n);return fs.readFileSync(file(n));
 };
 await verifyPublished(dir,m,commit,{download,attempts:1});assert.deepEqual(requests,publicFiles);
 let count=0;
 await verifyPublished(dir,m,commit,{download:async url=>{const u=new URL(url);count++;if(count===1)throw Error('temporary');return fs.readFileSync(file(u.pathname.slice(1)));},attempts:2});assert.equal(count,publicFiles.length+1);
 count=0;
 await assert.rejects(()=>verifyPublished(dir,m,commit,{download:async()=>{count++;return Buffer.from('wrong');},attempts:2}),/Published byte verification failed/);assert.equal(count,2);
 console.log('PASS: staging manifest, exact Hosting-only inventory, wrong project/config, missing/extra/symlink/tampered bytes, all published files and bounded read retries');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
