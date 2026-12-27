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
assert.equal([...html.matchAll(/\btkAiCategoryMap\(parsed,snapshot\.length,/g)].length,2);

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
// Actual inline preparation and diagnostics helpers; image decoder is exercised in Chromium.
const helperStart=html.indexOf('// Normalize receipt images on-device');
const helperEnd=html.indexOf('async function tkAiRequest(body){',helperStart);
assert(helperStart>=0&&helperEnd>helperStart);
const helperSource=html.slice(helperStart,helperEnd);
const helperVm=vm.createContext({tkAiReadErrorMessage});
vm.runInContext(helperSource,helperVm);
const {tkReceiptImagePlan,tkAiSafeHttpError,tkReceiptReadError}=vm.runInContext('({tkReceiptImagePlan,tkAiSafeHttpError,tkReceiptReadError})',helperVm);
assert.deepEqual({...tkReceiptImagePlan(345,1536)},{width:345,height:1536});
assert.deepEqual({...tkReceiptImagePlan(1500,9000)},{width:833,height:5000});
for(const [w,h] of [[12000,9000],[4000,4000],[10000,1]]){
 const p=tkReceiptImagePlan(w,h);assert(p.width>=1&&p.height>=1&&p.width*p.height<=10000000&&Math.max(p.width,p.height)<=5000);
}
for(const size of [0,NaN,Infinity,-1,1.2])assert.throws(()=>tkReceiptImagePlan(size,100));
for(const [reason,message] of [['billing','You have reached your specified API usage limits. PRIVATE'],['billing','Your credit balance is too low. PRIVATE'],['size','image exceeds maximum dimensions PRIVATE'],['format','Image does not match the provided media type PRIVATE'],['unknown','PRIVATE']]){
 const err=tkAiSafeHttpError(400,{type:'error',error:{type:'invalid_request_error',message}});
 assert.equal(err.tkAiReason,reason);
 const display=tkReceiptReadError(err,'request');
 assert.match(display,new RegExp('AI-'+reason.toUpperCase()));assert(!display.includes('PRIVATE'));
}
assert.match(tkReceiptReadError(tkAiSafeHttpError(400,{error:'PRIVATE'}),'request'),/AI-PROXY/);
assert.match(tkReceiptReadError(tkAiSafeHttpError(413,null),'request'),/AI-SIZE/);
assert.match(tkReceiptReadError(tkAiSafeHttpError(400,null),'request'),/AI-UNKNOWN/);
// Exercise the actual bundled handlers with in-memory files and a fake AI.
const handlers=[...html.matchAll(/const onPhoto=async ev=>\{[^\n]+/g)].map(m=>m[0]);
assert.equal(handlers.length,2);
for(const handler of handlers){
 for(const scenario of ['webp-jpg','pdf','unsupported','cancel','http','parse','file-read','prepare-fail']){
  const calls=[],errors=[],loading=[],warnings=[],preparedCalls=[];
  const actual=scenario==='pdf'?'application/pdf':'image/webp';
  const bytes=scenario==='unsupported'?Buffer.from('invalid'):samples[actual];
  const file=new Blob([bytes],{type:scenario==='pdf'?'application/pdf':'image/jpeg'});
  const context=vm.createContext({
   file,tkValidateAiFile,tkAiFileMediaType,tkAiReadErrorMessage,tkReceiptReadError,Ka:()=>true,
   tkPrepareReceiptBlob:async(f,media)=>{preparedCalls.push(media);assert.equal(f,file);if(scenario==="prepare-fail")throw Error("PRIVATE");return media==="application/pdf"?f:new Blob([samples["image/jpeg"]],{type:"image/jpeg"});},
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
    if(scenario==='http')throw tkAiSafeHttpError(400,{type:'error',error:{type:'invalid_request_error',message:'Image does not match the provided media type PRIVATE'}});
    return {content:[{text:scenario==='parse'?'bad json':'{"total":101,"category":"other","items":[]}'}]};
   },
   tkParseReceiptTotal:n=>n, setReceiptTotal:()=>{},setSn:()=>{},setDt:()=>{},
   items:[{id:1,cat:'other'}],reportCategories:[{id:'other'},{id:'food'},{id:'unclassified'}],upd:()=>{},
  });
  await vm.runInContext(handler+'\nonPhoto({target:{files:[file]}})',context);
  assert.deepEqual(preparedCalls,['unsupported','cancel'].includes(scenario)?[]:[actual]);
  if(['unsupported','cancel','file-read','prepare-fail'].includes(scenario))assert.equal(calls.length,0);
  else{
   assert.equal(calls.length,1);
   const payload=calls[0].messages[0].content[0];
   assert.equal(payload.type,actual==='application/pdf'?'document':'image');
   assert.equal(payload.source.media_type,actual==="application/pdf"?actual:"image/jpeg");
   assert.equal(payload.source.data,(actual==="application/pdf"?bytes:samples["image/jpeg"]).toString('base64'));
  }
  if(scenario==='unsupported')assert.match(warnings[0],/実際の形式/);
  if(scenario==='http')assert.match(errors.at(-1),/AI-FORMAT/);
  if(scenario==='prepare-fail')assert.match(errors.at(-1),/端末内で変換/);
  if(scenario==='parse')assert.match(errors.at(-1),/明細に変換/);
  if(scenario==='file-read')assert.match(errors.at(-1),/読み込めません/);
  if(loading.length)assert.deepEqual(loading,[true,false]);
  assert(!errors.join(' ').includes('PRIVATE'));
 }
}
console.log('PASS: AI file input boundaries, binary MIME signatures, safe error classification, JPEG preparation, unchanged PDF bytes, consent and both actual receipt handlers with mocked AI');

const master=JSON.parse(html.match(/tkCategorySubs=(\{[^\n]+?\}),tkCategoryOrder=/)[1]);
const categoryIds=[...Object.keys(master),'other','unclassified'];
const detailMap=tkAiCategoryMap([
 {i:1,c:'food',s:'snacks'},{i:2,c:'dining',s:'cafe'},{i:3,c:'entertainment',s:'toys'},
 {i:4,c:'food',s:'cafe'},{i:5,c:'food',s:'__proto__'},{i:6,c:'other'},{i:7,c:'food',s:'unknown'}
],7,categoryIds,master);
assert.deepEqual({...detailMap},{1:{cat:'food',sub:'snacks'},2:{cat:'dining',sub:'cafe'},3:{cat:'entertainment',sub:'toys'},4:{cat:'food',sub:''},5:{cat:'food',sub:''},6:{cat:'other',sub:''},7:{cat:'food',sub:''}});
assert.throws(()=>tkAiCategoryMap([{i:1,c:'unknown',s:'snacks'}],1,categoryIds,master));
const catHandlers=[...html.matchAll(/const onAiCat=async\(\)=>\{[\s\S]*?\n\};/g)].map(m=>m[0]);
assert.equal(catHandlers.length,2);
for(const handler of catHandlers){
 for(const scenario of ['normal','invalid-detail','invalid-major','malformed','http','stage','off','cancel','stale','stale-store','duplicate','unknown','adjustment']){
  const calls=[],loading=[],messages=[],consents=[];
  const items=[{id:1,name:'架空グミ',cat:'food',sub:'ingredients',amt:'123',tax:'inc',tc:60,sa:63},
   {id:2,name:'架空カフェ',cat:'daily',sub:'goods',amt:'456',tax:'8'},
   {id:3,name:'架空ガチャ',cat:'other',sub:'',amt:'300',tax:'inc'},
   {id:4,name:'調整',cat:'other',sub:'',amt:'-1',tax:'inc'}];
  const sn='架空店舗';
  let rows=items;
  const latest={current:{sn,items}},gate={current:false};
  const normal=[{i:1,c:'food',s:'snacks'},{i:2,c:'dining',s:'cafe'},{i:3,c:'entertainment',s:'toys'},{i:4,c:'food',s:'snacks'}];
  const context=vm.createContext({
   sn,items,aiGate:gate,aiLatest:latest,tkAiCategoryMap,tkCategorySubs:master,
   reportCategories:categoryIds.map(id=>({id,label:id})),tkReceiptAdjustmentName:'調整',
   AI_PROXY_URL:scenario==='stage'?'https://staging-ai-disabled.invalid/forbidden':'https://synthetic.invalid/',
   Ka:()=>scenario!=='off',qh:async value=>{consents.push(value);return scenario!=='cancel'},
   setAiLoad:v=>loading.push(v),setAiMsg:v=>messages.push(v),setItems:f=>{rows=f(rows)},
   tkAiRequest:async body=>{
    calls.push(body);assert.match(body.messages[0].content,/snacks=菓子・間食/);assert(!body.messages[0].content.includes('"amt"'));
    if(scenario==='http')throw Error('AI通信に失敗しました (HTTP 429)');
    if(scenario==='stale'){rows=items.map((r,i)=>i===0?{...r,sub:'drinks'}:r);latest.current.items=rows;}
    if(scenario==='stale-store')latest.current.sn='変更済';
    const parsed=scenario==='invalid-detail'?[{i:1,c:'food',s:'cafe'},{i:2,c:'dining',s:'bad'}]:
     scenario==='invalid-major'?[{i:1,c:'invalid',s:'snacks'}]:
     scenario==='unknown'?[{i:1,c:'unclassified',s:''}]:
     scenario==='adjustment'?[normal[3]]:normal;
    return {content:[{text:scenario==='malformed'?'PRIVATE':JSON.stringify(parsed)}]};
   }
  });
  await vm.runInContext(handler+'\n'+(scenario==='duplicate'?'Promise.all([onAiCat(),onAiCat()])':'onAiCat()'),context);
  const blocked=['stage','off','cancel'].includes(scenario);
  assert.equal(calls.length,blocked?0:1);assert.equal(gate.current,false);
  assert.equal(consents.length,['stage','off'].includes(scenario)?0:1);
  assert.deepEqual(loading,['stage','off'].includes(scenario)?[]:[true,false]);
  assert(!messages.join(' ').includes('PRIVATE'));
  if(['normal','duplicate'].includes(scenario)){
   assert.deepEqual(JSON.parse(JSON.stringify(rows)),[{...items[0],cat:'food',sub:'snacks'},{...items[1],cat:'dining',sub:'cafe'},{...items[2],cat:'entertainment',sub:'toys'},items[3]]);
   assert.match(messages.at(-1),/詳細分類 3 件/);
  }else if(scenario==='invalid-detail'){
   assert.equal(rows[0].sub,'ingredients');assert.equal(rows[1].cat,'dining');assert.equal(rows[1].sub,'');
  }else if(scenario==='stale')assert.equal(rows[0].sub,'drinks');
  else assert.equal(rows,items,scenario);
  if(scenario==='stage')assert.match(messages.at(-1),/検証環境ではAI分類提案は無効/);
  if(scenario==='http')assert.match(messages.at(-1),/HTTP 429/);
 }
}
assert.equal((html.match(/className:"tk-ai-category-status"/g)||[]).length,1);
console.log('PASS: both expense forms suggest validated optional subcategories, retain amounts, reject late/invalid results, prevent duplicate calls and disable live AI in staging');
