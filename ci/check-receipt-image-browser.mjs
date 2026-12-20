// Real isolated browser, generated images only. No app root, auth or AI calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [root='.',driver,chrome]=process.argv.slice(2);
assert(driver&&chrome,'Usage: check-receipt-image-browser.mjs ROOT DRIVER CHROME');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const start=html.indexOf('// Normalize receipt images on-device'),end=html.indexOf('// Categorize the returned HTTP error',start);
assert(start>=0&&end>start&&html.indexOf('// Normalize receipt images on-device',start+1)===-1);
const helpers=html.slice(start,end);
const {chromium}=await import(pathToFileURL(path.resolve(driver)).href);
const browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
try{
 const context=await browser.newContext({serviceWorkers:'block'});
 let requestCount=0;await context.route('**/*',r=>{requestCount++;return r.abort();});
 const page=await context.newPage();
 await page.setContent('<!doctype html><script>'+helpers+'</script>');
 const results=await page.evaluate(async()=>{
  const make=async(w,h,type,transparent=false)=>{
   const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');
   if(!transparent){ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);}
   ctx.fillStyle='#000';ctx.fillRect(10,10,50,60);
   const b=await new Promise(r=>c.toBlob(r,type,0.95));if(!b||b.type!==type)throw Error('fixture');
   return b;
  };
  const cases=[];
  for(const [w,h,type,transparent] of [[345,1536,'image/png',true],[1152,1536,'image/webp',false],[1000,6000,'image/jpeg',false],[4000,4000,'image/jpeg',false]]){
   const original=await make(w,h,type,transparent);
   const wronglyLabeled=original.slice(0,original.size,'image/jpeg');
   const output=await tkPrepareReceiptBlob(wronglyLabeled,type);
   const bytes=new Uint8Array(await output.slice(0,3).arrayBuffer());
   const bitmap=await createImageBitmap(output);
   const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0,1,1,0,0,1,1);
   const corner=[...ctx.getImageData(0,0,1,1).data];
   cases.push({w:bitmap.width,h:bitmap.height,type:output.type,size:output.size,bytes:[...bytes],corner});bitmap.close();
  }
  const pdf=new Blob(['%PDF-1.7 fixture'],{type:'application/pdf'});
  const pdfSame=await tkPrepareReceiptBlob(pdf,'application/pdf')===pdf;
  let rejected=false;try{await tkPrepareReceiptBlob(new Blob(['bad'],{type:'image/jpeg'}),'image/jpeg')}catch{rejected=true;}
  return {cases,pdfSame,rejected};
 });
 assert.equal(requestCount,0);
 assert(results.pdfSame&&results.rejected);
 assert.deepEqual(results.cases.map(c=>[c.w,c.h]),[[345,1536],[1152,1536],[833,5000],[3162,3162]]);
 for(const c of results.cases){
  assert.equal(c.type,'image/jpeg');assert(c.size>0&&c.size<=4*1024*1024);assert.deepEqual(c.bytes,[255,216,255]);assert(c.corner.slice(0,3).every(n=>n>=235));
 }
 console.log('PASS: actual Chromium receipt image decoding, MIME mismatch, JPEG normalization, aspect ratio, white background, size cap, PDF passthrough, invalid image rejection; no network');
 await context.close();
}finally{await browser.close();}
