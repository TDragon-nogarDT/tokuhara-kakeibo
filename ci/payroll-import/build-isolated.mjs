// Build a standalone, network-denied sandbox from the exact reviewed tarball.
// The generated artifact is for synthetic tests only until distribution review.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
const [tarball,bundlerTarball,out,mode]=process.argv.slice(2);assert(mode===undefined||mode==='--security-probe');assert(tarball&&bundlerTarball&&out,'Usage: node build-isolated.mjs PDFJS_TARBALL ESBUILD_LINUX_X64_TARBALL OUT_HTML');
assert.equal(createHash('sha512').update(readFileSync(bundlerTarball)).digest('base64'),'4xTZr1FUmSoQW4XIWmit3tzQrUTZM+N3P0XV8xROKYF50XfI7xeO90+1bZvNwxIufQ9hDQVRJH5YhgPVF8A/HQ==');
const tar=readFileSync(tarball);
assert.equal(createHash('sha512').update(tar).digest('base64'),'vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==');
const dir=mkdtempSync(path.join(tmpdir(),'tk-pdf-assets-'));
const local=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const safeJSON=value=>JSON.stringify(value).replace(/</g,'\\u003c');
try{
 execFileSync('tar',['-xzf',path.resolve(tarball),'-C',dir]);
 const pkg=path.join(dir,'package');
 assert.equal(JSON.parse(readFileSync(path.join(pkg,'package.json'))).version,'6.5.438');
 const assets={};
 for(const [key,sub,ext] of [['cMapUrl','cmaps',/\.bcmap$/],['standardFontDataUrl','standard_fonts',/\.(?:pfb|ttf)$/]]){
  assets[key]={};for(const name of readdirSync(path.join(pkg,sub)).sort())if(ext.test(name))assets[key][name]=readFileSync(path.join(pkg,sub,name)).toString('base64');
 }
 // Classic dedicated workers work in opaque frames; module-worker startup
 // was rejected in Chromium. Bundle the exact libraries into one script.
 const bundler=path.join(dir,'bundler');mkdirSync(bundler);
 execFileSync('tar',['-xzf',path.resolve(bundlerTarball),'-C',bundler]);
 const esbuild=path.join(bundler,'package','bin','esbuild');
 assert.equal(execFileSync(esbuild,['--version'],{encoding:'utf8'}).trim(),'0.28.2');
 writeFileSync(path.join(dir,'core.mjs'),local('./core.mjs'));
 const entry=local(mode==='--security-probe'?'./security-probe-worker.mjs':'./isolated-worker.mjs').replace('__PDF_MAIN__','./package/build/pdf.min.mjs').replace('__PDF_WORKER__','./package/build/pdf.worker.min.mjs').replace('__CORE__','./core.mjs').replace('__ASSETS__',()=>safeJSON(assets));
 writeFileSync(path.join(dir,'entry.mjs'),entry);
 execFileSync(esbuild,[path.join(dir,'entry.mjs'),'--bundle','--format=iife','--platform=browser','--target=chrome140','--define:import.meta.url=""','--minify','--legal-comments=inline','--outfile='+path.join(dir,'worker.js')],{stdio:'inherit'});
 const worker=readFileSync(path.join(dir,'worker.js'),'utf8');
 const script=local('./sandbox-shell.mjs').replace('__SOURCES__',()=>safeJSON(worker));
 assert(!/<\/script/i.test(script));
 const hash=createHash('sha256').update(script).digest('base64');
 const csp=`default-src 'none'; script-src 'sha256-${hash}' blob:; script-src-attr 'none'; worker-src blob:; connect-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-src 'none'; media-src 'none'; font-src 'none'; style-src 'none'; img-src 'none'`;
 // Preserve the package license as part of the generated document (not rendered).
 const license=['LICENSE','cmaps/LICENSE','standard_fonts/LICENSE_FOXIT','standard_fonts/LICENSE_LIBERATION'].map(name=>name+'\n'+readFileSync(path.join(pkg,name),'utf8')).join('\n\n').replace(/--/g,'- -');
 const html=`<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><title>PDF local sandbox</title></head><body><!-- PDF.js license\n${license}\n--><script>${script}</script></body></html>\n`;
 writeFileSync(out,html);
 console.log('Generated isolated synthetic sandbox',Buffer.byteLength(html),'bytes; SHA256',createHash('sha256').update(html).digest('hex'));
}finally{rmSync(dir,{recursive:true,force:true});}
