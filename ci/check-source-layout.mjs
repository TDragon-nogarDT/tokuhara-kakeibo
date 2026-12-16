// Test reversible source layout on the exact current HTML files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {partition,reconstruct,unpack,repack} from './source-layout.mjs';
const root=process.argv[2]||'.';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kakeibo-source-layout-'));
try{
 for(const [name,scripts] of [['index.html',4],['nextphase.html',1]]){
  const file=path.resolve(root,name),input=fs.readFileSync(file);
  const {manifest,parts}=partition(input);
  assert.equal(manifest.parts.filter(p=>p.kind!=='markup').length,scripts,'Script inventory changed; review');
  assert.deepEqual(reconstruct(manifest,parts),input);
  const work=path.join(dir,name+'-parts'),output=path.join(dir,name);
  assert.deepEqual(unpack(file,work),manifest);
  assert.deepEqual(repack(work,output),manifest);
  assert.deepEqual(fs.readFileSync(output),input);
  assert.throws(()=>unpack(file,work));
  assert.throws(()=>repack(work,output));
  const part=path.join(work,manifest.parts[1].file),original=fs.readFileSync(part),bad=path.join(dir,name+'-bad');
  fs.appendFileSync(part,'\n');
  assert.throws(()=>repack(work,bad),/Part integrity/);
  assert(!fs.existsSync(bad));
  fs.writeFileSync(part,original);
  fs.writeFileSync(path.join(work,'unexpected.txt'),'x');
  assert.throws(()=>repack(work,bad),/Unexpected or missing/);
  fs.rmSync(path.join(work,'unexpected.txt'));
  const manifestPath=path.join(work,'manifest.json');
  const modified=structuredClone(manifest);modified.parts[1].file='../outside.js';
  fs.writeFileSync(manifestPath,JSON.stringify(modified));
  assert.throws(()=>repack(work,bad),/Unsafe manifest path/);
  assert(!fs.existsSync(bad));
  console.log('PASS: '+name+' '+scripts+' scripts, '+input.length+' bytes, lossless reconstruction, overwrite and integrity protection');
 }
 assert.throws(()=>partition(Buffer.from([0xff])));
 assert.throws(()=>partition(Buffer.from('<script src="other.js"></script>')),/Unknown script attributes/);
}finally{fs.rmSync(dir,{recursive:true,force:true});}
