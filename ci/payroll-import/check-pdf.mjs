// Synthetic files only. Run this script with a locally unpacked pdfjs-dist
// package path; no real personal PDFs. Use a process-level timeout.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {extractSyntheticPdf} from './pdf-extract-lab.mjs';
const pkg=path.resolve(process.argv[2]||'.');
const pdfjs=await import(pathToFileURL(path.join(pkg,'legacy/build/pdf.mjs')));
const fixtures=JSON.parse(readFileSync(new URL('./fixtures.json',import.meta.url),'utf8'));
const assets={cMapUrl:path.join(pkg,'cmaps')+path.sep,standardFontDataUrl:path.join(pkg,'standard_fonts')+path.sep};
for(const kind of ['salary','bonus','withholding']){
 const encoded=fixtures[kind];
 const result=await extractSyntheticPdf(pdfjs,new Uint8Array(Buffer.from(encoded,'base64')),kind,assets);
 assert.equal(result.status,'review',JSON.stringify(result));
 if(kind==='salary'){assert.equal(result.fields.gross.value,500000);assert.equal(result.fields.net.value,385000);assert.equal(result.payMonth.value,'2026-12');assert.equal(result.fields.incomeTax.value,24000);}
 if(kind==='bonus'){assert.equal(result.fields.gross.value,1000000);assert.equal(result.fields.net.value,800000);assert.equal(result.payMonth.value,'2026-12');assert.equal(result.fields.residentTax.value,0);}
 if(kind==='withholding'){assert.equal(result.year.value,2026);assert.equal(result.fields.payment.value,7000000);assert.equal(result.fields.withholdingTax.value,250000);}
 assert(!JSON.stringify(result).includes('給与明細書'));
 const wrong=await extractSyntheticPdf(pdfjs,new Uint8Array(Buffer.from(encoded,'base64')),kind==='salary'?'bonus':'salary',assets);
 assert.equal(wrong.status,'manual');
 console.log('PASS real synthetic PDF extraction: '+kind);
}

for(const [name,reason] of [['multiPage','one-page-only'],['empty','no-text'],['restricted','restricted'],['password','pdf-unreadable']]){
 const result=await extractSyntheticPdf(pdfjs,new Uint8Array(Buffer.from(fixtures[name],'base64')),'salary',assets);
 assert.equal(result.status,'manual',name);
 assert.equal(result.reason,reason,name);
 console.log('PASS PDF rejection: '+name);
}
assert.equal((await extractSyntheticPdf(pdfjs,new TextEncoder().encode('%PDF-broken'),'salary',assets)).status,'manual');
