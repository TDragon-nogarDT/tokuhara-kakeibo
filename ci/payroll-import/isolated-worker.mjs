// This module is copied into a fresh, opaque-origin dedicated worker by the
// sandbox build. It never receives app credentials, storage keys or file names.
// The PDF display and parser modules run in this worker, never in the app or DOM.
import * as pdfjs from '__PDF_MAIN__';
import '__PDF_WORKER__';
import {parsePayrollCandidates} from '__CORE__';
const assets=__ASSETS__;
const MAX=10*1024*1024;
const kinds=['salary','bonus','withholding'];
const manual=reason=>({status:'manual',reason});
let started=false;
class EmbeddedBinaryDataFactory{
 async fetch({kind,filename}){
  if(!['cMapUrl','standardFontDataUrl'].includes(kind)||typeof filename!=='string'||!Object.hasOwn(assets[kind],filename))throw Error('asset');
  return Uint8Array.fromBase64(assets[kind][filename]);
 }
}
// Worker entry only: imported PDF worker uses its in-process message interface.
// This is still a real browser worker; there is no parser on the app's UI thread.
self.addEventListener('message',async event=>{
 if(started||event.data?.type!=='parse'||event.ports.length!==1)return;
 started=true;
 const port=event.ports[0];
 let task,result=manual('pdf-unreadable');
 try{
  if(self.origin!=='null'||typeof document!=='undefined'||pdfjs.version!=='6.5.438')throw Error('isolation');
  const {bytes,kind}=event.data;
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<5||bytes.byteLength>MAX||!kinds.includes(kind))result=manual('file-size-or-type');
  else{
   const view=new Uint8Array(bytes);
   if(String.fromCharCode(...view.subarray(0,5))!=='%PDF-')result=manual('file-size-or-type');
   else{
    task=pdfjs.getDocument({data:view,BinaryDataFactory:EmbeddedBinaryDataFactory,
     cMapPacked:true,useWorkerFetch:false,stopAtErrors:true,disableFontFace:true,useSystemFonts:false,
     enableXfa:false,enableWebGPU:false,useWasm:false,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,
     disableWorkerRendering:true,disableAutoFetch:true,disableStream:true,disableRange:true,
     maxImageSize:1,verbosity:0});
    // Do not request a password or attempt to repair a user-protected document.
    const doc=await task.promise;
    if(doc.numPages!==1)result=manual('one-page-only');
    else if(await doc.getPermissions()!==null||(await doc.getMetadata()).info.EncryptFilterName!==null)result=manual('restricted');
    else{
     const page=await doc.getPage(1);
     // Stream and count text before accumulation; the worker's hard deadline
     // also covers decompression and library internals before the first chunk.
     const reader=page.streamTextContent().getReader();
     const items=[];let chars=0;
     try{
      for(;;){const {value,done}=await reader.read();if(done)break;
       for(const item of value.items){
        if(items.length>=5000||(chars+=typeof item.str==='string'?item.str.length:0)>120000)throw Error('limit');
        items.push(item);
       }
      }
      result=parsePayrollCandidates([items],kind);
     }finally{reader.releaseLock();}
    }
   }
  }
 }catch(error){result=manual(error?.name==='PasswordException'?'password-required':'pdf-unreadable');}
 finally{try{if(task)await task.destroy();}catch{result=manual('pdf-unreadable');}}
 port.postMessage(result);port.close();self.close();
});
