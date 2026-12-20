// Validate the actual imported module in both ordinary and isolated builds.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const {tkValidateAiFile,tkAiCategoryMap,tkAiFileMediaType,tkAiReadErrorMessage}=await import(pathToFileURL(path.resolve(root,'ai-integrity.mjs')).href);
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
assert.equal(html.split('import { tkValidateAiFile, tkAiCategoryMap, tkAiFileMediaType, tkAiReadErrorMessage } from "./ai-integrity.mjs";').length,2);
assert.equal([...html.matchAll(/\btkValidateAiFile\(file\)/g)].length,2);
assert.equal([...html.matchAll(/\btkAiCategoryMap\(parsed,items\.length,/g)].length,2);

// Synthetic signatures only. No use of real receipt data or network calls.
const samples={
 'image/jpeg':Buffer.from([255,216,255,224,0,16]),
 'image/png':Buffer.from([137,80,78,71,13,10,26,10]),
 'image/gif':Buffer.from('GIF89a'),
 'image/webp':Buffer.from('RIFFxxxxWEBPVP8 '),
 'application/pdf':Buffer.from('%PDF-1.7')
};
for(const [actual,bytes] of Object.entries(samples)){
 for(const declared of Object.keys(samples)){
  const file=new Blob([bytes],{type:declared});
  if((actual==='application/pdf')!==(declared==='application/pdf'))await assert.rejects(tkAiFileMediaType(file),/実際の形式/);
  else assert.equal(await tkAiFileMediaType(file),actual);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes);
 }
}
for(const bad of ['RIFFxxxxWAVEVP8 ','RIFFxxxxWEBP','GIF89','%PDF','not an image'])await assert.rejects(tkAiFileMediaType(new Blob([bad],{type:'image/jpeg'})),/実際の形式/);
await assert.rejects(tkAiFileMediaType(new Blob(['abc'],{type:'image/svg+xml'})),/対応していない/);
await assert.rejects(tkAiFileMediaType({type:'image/jpeg',size:max+1}),/14MiB/);
await assert.rejects(tkAiFileMediaType({type:'image/jpeg',size:20,slice(){throw Error('PRIVATE')}}),/読み込めません/);
for(const code of [400,401,403,413,429,500,529]){
 assert.match(tkAiReadErrorMessage(Error('AI通信に失敗しました (HTTP '+code+')'),'request'),new RegExp('HTTP '+code));
}
for(const phase of ['file','request','parse','apply']){
 assert(!tkAiReadErrorMessage(Error('PRIVATE receipt/token'),'request').includes('PRIVATE'));
 assert(!tkAiReadErrorMessage(Error('PRIVATE receipt/token'),phase).includes('PRIVATE'));
}
assert.match(tkAiReadErrorMessage(Error('AI応答の形式が不正または未完了です'),'request'),/不完全/);
assert.match(tkAiReadErrorMessage(Error('AI機能がOFFです'),'request'),/OFF/);
// Exercise the actual bundled handlers with in-memory files and a fake AI.
const handlers=[...html.matchAll(/const onPhoto=async ev=>\{[^\n]+/g)].map(m=>m[0]);
assert.equal(handlers.length,2);
for(const handler of handlers){
 for(const scenario of ['webp-jpg','pdf','unsupported','cancel','http','parse','file-read']){
  const calls=[],errors=[],loading=[],warnings=[];
  const actual=scenario==='pdf'?'application/pdf':'image/webp';
  const bytes=scenario==='unsupported'?Buffer.from('invalid'):samples[actual];
  const file=new Blob([bytes],{type:scenario==='pdf'?'application/pdf':'image/jpeg'});
  const context=vm.createContext({
   file,tkValidateAiFile,tkAiFileMediaType,tkAiReadErrorMessage,Ka:()=>true,
   Yr:(m)=>warnings.push(m),qh:async()=>scenario!=='cancel',
   setPl:v=>loading.push(v),setPe:v=>errors.push(v),
   FileReader:class {
    async readAsDataURL(f){
     if(scenario==='file-read'){this.onerror(Error('PRIVATE'));return;}
     this.result='data:'+f.type+';base64,'+Buffer.from(await f.arrayBuffer()).toString('base64');this.onload();
    }
   },
   Q$:v=>v?'personal':'joint',
   tkAiRequest:async body=>{
    calls.push(body);
    if(scenario==='http')throw Error('AI通信に失敗しました (HTTP 400)');
    return {content:[{text:scenario==='parse'?'bad json':'{"total":101,"category":"other","items":[]}'}]};
   },
   tkParseReceiptTotal:n=>n, setReceiptTotal:()=>{},setSn:()=>{},setDt:()=>{},
   items:[{id:1,cat:'other'}],upd:()=>{},
  });
  await vm.runInContext(handler+'\nonPhoto({target:{files:[file]}})',context);
  if(['unsupported','cancel','file-read'].includes(scenario))assert.equal(calls.length,0);
  else{
   assert.equal(calls.length,1);
   const payload=calls[0].messages[0].content[0];
   assert.equal(payload.type,actual==='application/pdf'?'document':'image');
   assert.equal(payload.source.media_type,actual);
   assert.equal(payload.source.data,bytes.toString('base64'));
  }
  if(scenario==='unsupported')assert.match(warnings[0],/実際の形式/);
  if(scenario==='http')assert.match(errors.at(-1),/HTTP 400/);
  if(scenario==='parse')assert.match(errors.at(-1),/明細に変換/);
  if(scenario==='file-read')assert.match(errors.at(-1),/読み込めません/);
  if(loading.length)assert.deepEqual(loading,[true,false]);
  assert(!errors.join(' ').includes('PRIVATE'));
 }
}
console.log('PASS: AI file input boundaries, binary MIME signatures, safe error classification, unchanged bytes, consent and both actual receipt handlers with mocked AI');
