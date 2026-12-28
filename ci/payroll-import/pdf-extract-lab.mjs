// Credential-free development harness ONLY. Never publish or call from the
// application until sandbox, network, timeout and distribution gates pass.
import {parsePayrollCandidates} from './core.mjs';
export const PINNED_PDFJS_VERSION='6.5.438';
export async function extractSyntheticPdf(pdfjs,bytes,kind,assets){
 if(pdfjs.version!==PINNED_PDFJS_VERSION)throw Error('library-version');
 if(!(bytes instanceof Uint8Array)||bytes.length<5||bytes.length>10*1024*1024)throw Error('file-size');
 if(String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw Error('file-type');
 let task;
 try{
  // Only local package paths supplied by the test runner. No URLs from PDF.
  task=pdfjs.getDocument({data:bytes.slice(),cMapUrl:assets.cMapUrl,cMapPacked:true,
   standardFontDataUrl:assets.standardFontDataUrl,
   useWorkerFetch:false,stopAtErrors:true,disableFontFace:true,useSystemFonts:false,
   enableXfa:false,useWasm:false,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,
   disableAutoFetch:true,disableStream:true,disableRange:true,verbosity:0});
  const doc=await task.promise;
  if(doc.numPages!==1)return {status:'manual',reason:'one-page-only'};
  const permissions=await doc.getPermissions();
  if(permissions!==null)return {status:'manual',reason:'restricted'};
  const page=await doc.getPage(1);
  const text=await page.getTextContent();
  return parsePayrollCandidates([text.items],kind);
 }catch{return {status:'manual',reason:'pdf-unreadable'};}
 finally{if(task)await task.destroy();}
}
