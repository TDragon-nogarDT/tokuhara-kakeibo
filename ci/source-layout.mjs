// Lossless archival extraction of the existing built HTML, not a React source compiler.
// Do not commit extracted files or publish them. No dependency installation is required.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const filename=(i,kind)=>String(i).padStart(3,'0')+(kind==='markup'?'-markup.txt':kind==='module'?'-script.mjs':kind==='importmap'?'-importmap.json':'-script.js');
const kinds=new Set(['markup','module','classic','importmap']);
export function partition(bytes){
 const html=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
 assert(Buffer.from(html).equals(bytes),'UTF-8 roundtrip failed');
 const matches=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
 assert(matches.length>0,'No scripts found');
 const parts=[];
 const push=(kind,value)=>parts.push({kind,bytes:Buffer.from(value,'utf8')});
 let pos=0;
 for(const m of matches){
  assert(['',' type="module"',' type="module" crossorigin',' type="importmap"'].includes(m[1]),'Unknown script attributes; manual review required');
  const start=m.index+m[0].indexOf('>')+1,end=start+m[2].length;
  assert(start>=pos&&html.slice(start,end)===m[2],'Script boundary mismatch');
  push('markup',html.slice(pos,start));
  push(m[1]===' type="importmap"'?'importmap':m[1].includes('module')?'module':'classic',m[2]);
  pos=end;
 }
 push('markup',html.slice(pos));
 assert(Buffer.concat(parts.map(p=>p.bytes)).equals(bytes),'Partition mismatch');
 return {manifest:{format:1,bytes:bytes.length,sha256:hash(bytes),parts:parts.map((p,i)=>({file:filename(i,p.kind),kind:p.kind,bytes:p.bytes.length,sha256:hash(p.bytes)}))},parts:parts.map(p=>p.bytes)};
}
export function reconstruct(manifest,parts){
 assert(manifest?.format===1&&Array.isArray(manifest.parts)&&manifest.parts.length>=3&&manifest.parts.length%2===1,'Invalid manifest');
 assert.equal(parts.length,manifest.parts.length,'Part count mismatch');
 for(let i=0;i<parts.length;i++){
  const p=manifest.parts[i],b=parts[i];
  assert(kinds.has(p.kind)&&((i%2===0)===(p.kind==='markup'))&&p.file===filename(i,p.kind),'Invalid part sequence');
  assert(Buffer.isBuffer(b)&&b.length===p.bytes&&hash(b)===p.sha256,'Part integrity failed: '+p.file);
 }
 const result=Buffer.concat(parts);
 assert(result.length===manifest.bytes&&hash(result)===manifest.sha256,'Original integrity failed');
 return result;
}
export function unpack(input,dest){
 const {manifest,parts}=partition(fs.readFileSync(input));
 fs.mkdirSync(dest); // refuse to overwrite a pre-existing directory
 for(let i=0;i<parts.length;i++)fs.writeFileSync(path.join(dest,manifest.parts[i].file),parts[i],{flag:'wx'});
 fs.writeFileSync(path.join(dest,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 return manifest;
}
export function repack(dir,output){
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
 assert(manifest?.format===1&&Array.isArray(manifest.parts),'Invalid manifest');
 const names=manifest.parts.map((p,i)=>{
  assert(kinds.has(p.kind)&&p.file===filename(i,p.kind),'Unsafe manifest path');
  return p.file;
 });
 assert.deepEqual(fs.readdirSync(dir).sort(),['manifest.json',...names].sort(),'Unexpected or missing part files');
 const parts=names.map(n=>{
  const file=path.join(dir,n);assert(fs.lstatSync(file).isFile(),'Part must be a regular file');
  return fs.readFileSync(file);
 });
 const bytes=reconstruct(manifest,parts);
 fs.writeFileSync(output,bytes,{flag:'wx'});
 return manifest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [command,input,output]=process.argv.slice(2);
 assert(input&&output&&['unpack','repack'].includes(command),'Usage: node ci/source-layout.mjs unpack <html> <new-dir> OR repack <dir> <new-html>');
 const manifest=command==='unpack'?unpack(input,output):repack(input,output);
 console.log('PASS: '+manifest.parts.length+' parts, '+manifest.bytes+' bytes, SHA256 '+manifest.sha256);
}
