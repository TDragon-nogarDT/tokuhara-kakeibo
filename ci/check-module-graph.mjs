// Verify actual static ES-module linkage without evaluating any app code.
// Run with node --experimental-vm-modules. No real Firebase/network/storage access.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {verifyReleaseShell} from './release-shell.mjs';
import {publicFiles,publicModules,shellPaths} from './public-files.mjs';
const root=path.resolve(process.argv[2]||'.');
const strict=process.argv.includes('--exact');
function sameSet(actual,expected,label){
 assert.equal(new Set(actual).size,actual.length,label+': duplicate');
 assert.deepEqual([...actual].sort(),[...expected].sort(),label+': missing or unexpected entries');
}
for(const f of publicFiles)assert(fs.lstatSync(path.join(root,f)).isFile(),f+' must be a regular file');
if(strict)sameSet(fs.readdirSync(root),publicFiles,'isolated public directory');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const sw=read('sw.js');
const raw=sw.match(/^const APP_SHELL = (\[[^\n]+\]);$/m);
assert(raw,'Review APP_SHELL declaration');
sameSet(JSON.parse(raw[1]),shellPaths,'Service Worker precache');
const files=Object.fromEntries(publicFiles.map(name=>[name,read(name)]));
const version=files['index.html'].match(/window\.APP_VERSION="([^"]+)"/)?.[1];
assert(version);verifyReleaseShell(files,version);
const ctx=vm.createContext({});
const modules=new Map(publicModules.map(name=>['./'+name,new vm.SourceTextModule(read(name),{context:ctx,identifier:name})]));
const scripts=[...read('index.html').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(m=>/\btype="module"/.test(m[1]));
assert.equal(scripts.length,2);
const entry=scripts.map((m,i)=>new vm.SourceTextModule(m[2],{context:ctx,identifier:'index.html#'+i}));
sameSet(entry.flatMap(m=>m.dependencySpecifiers),[...modules.keys()],'HTML static module imports');
const edges=[];
const link=(specifier,from)=>{
 assert(modules.has(specifier),'Unreviewed static module import '+specifier+' from '+from.identifier);
 edges.push([from.identifier,specifier]);
 return modules.get(specifier);
};
for(const m of entry)await m.link(link);
for(const [name,m] of modules)assert.equal(m.status,'linked',name+' must be linked');
assert(edges.some(([from,to])=>from==='receipt-integrity.mjs'&&to==='./split-integrity.mjs'));
// Guard against silent weakening of the exact set comparison.
assert.throws(()=>sameSet([...shellPaths,'./unexpected.mjs'],shellPaths,'extra'));
assert.throws(()=>sameSet(shellPaths.slice(1),shellPaths,'missing'));
assert.throws(()=>sameSet([...shellPaths,shellPaths[0]],shellPaths,'duplicate'));
console.log('PASS: '+publicModules.length+' static modules linked (no evaluation), '+publicFiles.length+' reviewed files, exact SW shell'+(strict?', exact isolated output':''));
console.log('Internal module edges: '+JSON.stringify(edges.filter(([from])=>!from.startsWith('index.html#'))));
