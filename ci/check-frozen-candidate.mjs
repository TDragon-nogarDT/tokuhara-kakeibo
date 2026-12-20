// One-off read-only preflight. A freeze snapshot is evidence, not authorization.
// Run with an explicit source directory and reviewed manifest; never deploys or
// obtains credentials. Do not add a historic snapshot as a gate for future releases.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {publicFiles} from './public-files.mjs';
import {inventory} from './staging-release.mjs';

const [sourceArg,manifestArg,stagingArg,...extra]=process.argv.slice(2);
assert(sourceArg&&manifestArg&&!extra.length,'Usage: node ci/check-frozen-candidate.mjs SOURCE MANIFEST [ISOLATED_STAGING_BUILD]');
const source=path.resolve(sourceArg);
const manifest=JSON.parse(fs.readFileSync(manifestArg,'utf8'));
assert.equal(manifest.schema,1);
assert.equal(manifest.approvedForDeployment,false,'Freeze record is not deployment approval');
assert(/^v[0-9A-Za-z.-]+$/.test(manifest.version)&&!manifest.version.endsWith('-STAGING'),'Source version required');
for(const key of ['sourceTestedCommit','baseMainCommit','previousStagingCommit','previousStagingWorkflowBlob'])assert(/^[a-f0-9]{40}$/.test(manifest[key]),'Full SHA required: '+key);
assert(Number.isSafeInteger(manifest.sourceTestedWorkflowRun)&&manifest.sourceTestedWorkflowRun>0);
assert(Array.isArray(manifest.publicFiles));
assert.deepEqual(manifest.publicFiles.map(f=>f.path).sort(),[...publicFiles].sort(),'Public allowlist changed');
const sha256=b=>crypto.createHash('sha256').update(b).digest('hex');
const gitBlob=b=>crypto.createHash('sha1').update(Buffer.from('blob '+b.length+'\x00')).update(b).digest('hex');
const regular=(root,name)=>{
 const file=path.join(root,name);
 assert(fs.lstatSync(file).isFile(),'Not a regular file: '+name);
 return fs.readFileSync(file);
};
for(const f of manifest.publicFiles){
 const bytes=regular(source,f.path);
 assert.equal(bytes.length,f.bytes,'Length mismatch: '+f.path);
 assert.equal(sha256(bytes),f.sha256,'SHA-256 mismatch: '+f.path);
 assert.equal(gitBlob(bytes),f.gitBlob,'Git blob mismatch: '+f.path);
}
const version=(root)=>{
 const html=regular(root,'index.html').toString('utf8'),sw=regular(root,'sw.js').toString('utf8');
 const a=html.match(/window\.APP_VERSION="([^"]+)"/)?.[1],b=sw.match(/const CACHE_VERSION = "([^"]+)";/)?.[1];
 assert(a&&a===b,'HTML and service worker version mismatch');
 return a;
};
assert.equal(version(source),manifest.version);
console.log('PASS: '+manifest.publicFiles.length+' frozen source asset lengths, SHA-256, Git blob, HTML/SW version');
if(stagingArg){
 // Existing staging inventory validates exact allowlist, regular files, Hosting
 // destination, and no-store configuration. Only HTML and SW may be rewritten.
 const stage=path.resolve(stagingArg),digests=inventory(stage);
 assert.equal(version(path.join(stage,'public')),manifest.version+'-STAGING');
 for(const f of manifest.publicFiles.filter(f=>!['index.html','sw.js'].includes(f.path)))assert.equal(digests[f.path],f.sha256,'Staging changed shared asset: '+f.path);
 assert.notEqual(digests['index.html'],manifest.publicFiles.find(f=>f.path==='index.html').sha256,'Staging HTML was not transformed');
 assert.notEqual(digests['sw.js'],manifest.publicFiles.find(f=>f.path==='sw.js').sha256,'Staging SW was not transformed');
 console.log('PASS: isolated staging inventory, version and unchanged shared assets');
}
console.log('Read-only freeze preflight; live configuration, CI status and deploy approval require separate checks.');
