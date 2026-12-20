// Deterministic release shell metadata. No network, credentials or deployment.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {publicModules,shellPaths} from './public-files.mjs';

export const sri=bytes=>'sha256-'+createHash('sha256').update(bytes).digest('base64');
export const shellUrl=(p,v)=>p.endsWith('.mjs')?p+'?v='+v:p;
export const versionedShellPaths=v=>shellPaths.map(p=>shellUrl(p,v));
export const releaseImportMap=(files,v)=>({
 imports:Object.fromEntries(publicModules.map(n=>['./'+n,shellUrl('./'+n,v)])),
 integrity:Object.fromEntries(publicModules.map(n=>[shellUrl('./'+n,v),sri(files[n])]))
});
export const shellIntegrity=files=>Object.fromEntries(shellPaths.map(p=>[p,sri(files[p==='./'?'index.html':p.slice(2)])]));
const mapRe=/<script type="importmap">([^<]*)<\/script>/;
const integrityRe=/^const SHELL_INTEGRITY = (\{[^\n]+\});$/m;
export function replaceImportMap(html,files,v){
 assert(mapRe.test(html),'Missing release import map');
 return html.replace(mapRe,(_,old)=>'<script type="importmap">'+JSON.stringify(releaseImportMap(files,v))+'</script>');
}
export function replaceShellIntegrity(sw,files){
 assert(integrityRe.test(sw),'Missing shell manifest');
 return sw.replace(integrityRe,()=> 'const SHELL_INTEGRITY = '+JSON.stringify(shellIntegrity(files))+';');
}
export function verifyReleaseShell(files,v){
 const html=files['index.html'],sw=files['sw.js'],m=html.match(mapRe),i=sw.match(integrityRe);
 assert(m&&i,'Missing versioned release metadata');
 assert(html.indexOf(m[0])<html.indexOf('<script type="module"'),'Import map must precede module scripts');
 assert.deepEqual(JSON.parse(m[1]),releaseImportMap(files,v),'Versioned module URLs or checksums differ');
 assert.deepEqual(JSON.parse(i[1]),shellIntegrity(files),'Shell checksums differ');
}
