// Validate the actual imported module in both ordinary and isolated builds.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const {tkValidateAiFile,tkAiCategoryMap}=await import(pathToFileURL(path.resolve(root,'ai-integrity.mjs')).href);
const max=14*1024*1024;
for(const type of ['image/jpeg','image/png','image/gif','image/webp','application/pdf']){
 for(const size of [1,max-1,max])assert.doesNotThrow(()=>tkValidateAiFile({type,size}));
}
for(const value of [null,undefined,{}, {type:'image/svg+xml',size:1},{type:'image/jpeg',size:0},{type:'image/jpeg',size:-1},{type:'image/jpeg',size:max+1},{type:'image/jpeg',size:Infinity},{type:'image/jpeg',size:NaN},{type:'image/jpeg',size:'1'}])assert.throws(()=>tkValidateAiFile(value));
const ids=['food','other'];
const entries=[{i:2,c:'other'},{i:1,c:'food'}];
const before=JSON.stringify(entries);
const map=tkAiCategoryMap(entries,2,ids);
assert.equal(Object.getPrototypeOf(map),null);
assert.deepEqual({...map},{1:'food',2:'other'});
assert.equal(JSON.stringify(entries),before);
assert.deepEqual({...tkAiCategoryMap([],0,ids)},{});
assert.deepEqual({...tkAiCategoryMap([{i:2,c:'food'}],3,ids)},{2:'food'});
for(const input of [null,{},[null],[{i:0,c:'food'}],[{i:3,c:'food'}],[{i:1.1,c:'food'}],[{i:'1',c:'food'}],[{i:1,c:'unknown'}],[{i:1,c:'food'},{i:1,c:'other'}]])assert.throws(()=>tkAiCategoryMap(input,2,ids));
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html.split('import { tkValidateAiFile, tkAiCategoryMap } from "./ai-integrity.mjs";').length,2);
assert.equal([...html.matchAll(/\btkValidateAiFile\(file\)/g)].length,2);
assert.equal([...html.matchAll(/\btkAiCategoryMap\(parsed,items\.length,/g)].length,2);
console.log('PASS: AI module MIME/size boundaries, category indices, duplicate rejection, no input mutation and both form call sites');
