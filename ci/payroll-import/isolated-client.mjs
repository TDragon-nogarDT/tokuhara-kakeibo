// Application-side read-only adapter. No UI, credentials, writes, or storage.
// A caller must cancel on every scope/form/auth change; see README.
const KINDS=['salary','bonus','withholding'];
const MAX=10*1024*1024;
const monthly=['gross','net','incomeTax','residentTax','socialInsurance','otherDeductions','adjustments','deductionTotal','nonTaxablePay','taxablePay'];
const annual=['payment','employmentIncome','incomeDeductions','withholdingTax','socialInsuranceTotal','basicDeduction','spouseDeduction','lifeInsuranceDeduction','earthquakeInsuranceDeduction','housingLoanTaxCredit'];
const reasons=['file-size-or-type','pdf-unreadable','password-required','sandbox-unavailable','timeout','restricted','one-page-only','no-text','layout-or-limit','kind-unknown-or-mismatch','kind-title-not-found','kind-title-with-labels'];
const manual=reason=>({status:'manual',reason});
function exactKeys(value,keys){return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));}
function validatedField(x,predicate){
 if(!exactKeys(x,['value','state']))throw Error('shape');
 if(x.state==='candidate'&&predicate(x.value))return {state:x.state,value:x.value};
 if(['blank','unread','ambiguous'].includes(x.state)&&x.value===null)return {state:x.state,value:null};
 throw Error('shape');
}
export function validateCandidate(result,kind){
 try{
  if(result?.status==='manual'){
   const reason=reasons.includes(result.reason)?result.reason:'sandbox-unavailable';
   if(['kind-title-not-found','kind-title-with-labels'].includes(reason)&&Object.hasOwn(result,'diagnostic')){
    const keys=kind==='withholding'?['payment','withholdingTax','employmentIncome','year']:['gross','net','deductionTotal','payMonth'];
    if(!KINDS.includes(kind)||!exactKeys(result.diagnostic,keys)||!keys.every(k=>['candidate','blank','unread','ambiguous'].includes(result.diagnostic[k])))throw Error('diagnostic');
    return {...manual(reason),diagnostic:Object.fromEntries(keys.map(k=>[k,result.diagnostic[k]]))};
   }
   return manual(reason);
  }
  const fallback=result?.kindState==='user-confirm';
  if(!KINDS.includes(kind)||!exactKeys(result,['status','kind','fields','year','payMonth',...(fallback?['kindState']:[])])||result.status!=='review'||result.kind!==kind)throw Error('shape');
  const keys=kind==='withholding'?annual:monthly;
  if(!exactKeys(result.fields,keys))throw Error('fields');
  const fields=Object.fromEntries(keys.map(k=>[k,validatedField(result.fields[k],x=>Number.isSafeInteger(x)&&x<=1e9&&x>=(['incomeTax','residentTax','deductionTotal','adjustments'].includes(k)?-1e9:0))]));
  if(kind==='withholding'&&result.payMonth!==null||kind!=='withholding'&&result.year!==null)throw Error('shape');
  const checked={status:'review',kind,fields,year:kind==='withholding'?validatedField(result.year,x=>Number.isInteger(x)&&x>=1900&&x<=9998):null,
   payMonth:kind!=='withholding'?validatedField(result.payMonth,x=>typeof x==='string'&&/^(?:19\d\d|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/.test(x)&&x.slice(0,4)!=='9999'):null};
  if(fallback&&(kind==='withholding'||checked.payMonth?.state!=='candidate'||!['gross','net','deductionTotal'].every(k=>fields[k].state==='candidate')||fields.net.value>fields.gross.value))throw Error('shape');
  return {...checked,...(fallback?{kindState:'user-confirm'}:{})};
 }catch{return manual('sandbox-unavailable');}
}
export function createIsolatedReader({document:doc=globalThis.document,timeout=15000}={}){
 // Same-origin, predetermined asset only. Never accept a PDF URL or arbitrary
 // iframe URL, and don't fall back to an unsandboxed worker or parser.
 const url=new URL('./payroll-sandbox.html',doc.URL);
 const deadline=Math.min(15000,Math.max(50,Number(timeout)||15000));
 let current=null;
 const cancel=()=>{current?.finish({status:'cancelled'});};
 function read(file,kind){
  cancel();
  if(!KINDS.includes(kind)||!file||!Number.isSafeInteger(file.size)||file.size<5||file.size>MAX||typeof file.arrayBuffer!=='function')return Promise.resolve(manual('file-size-or-type'));
  return new Promise(resolve=>{
   let frame,port,transferPort,timer,done=false;
   const job={finish(result){if(done)return;done=true;clearTimeout(timer);port?.close();transferPort?.close();frame?.remove();if(current===job)current=null;resolve(result);}};
   current=job;timer=setTimeout(()=>job.finish(manual('timeout')),deadline);
   try{
    frame=doc.createElement('iframe');frame.hidden=true;frame.setAttribute('sandbox','allow-scripts');frame.setAttribute('referrerpolicy','no-referrer');
    frame.title='PDF読み取り';frame.src=url.href;
    frame.addEventListener('error',()=>job.finish(manual('sandbox-unavailable')),{once:true});
    frame.addEventListener('load',()=>{
     if(done)return;
     try{
      const channel=new MessageChannel();port=channel.port1;transferPort=channel.port2;
      let ready=false;
      port.onmessageerror=()=>job.finish(manual('sandbox-unavailable'));
      port.onmessage=async({data})=>{
       if(done)return;
       if(!ready){
        if(!exactKeys(data,['status'])||data.status!=='ready'){job.finish(manual('sandbox-unavailable'));return;}
        ready=true;
        try{
         const bytes=await file.arrayBuffer();if(done)return;
         if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==file.size){job.finish(manual('file-size-or-type'));return;}
         port.postMessage({type:'parse',kind,bytes},[bytes]);
        }catch{job.finish(manual('pdf-unreadable'));}
        return;
       }
       job.finish(validateCandidate(data,kind));
      };
      frame.contentWindow.postMessage({type:'tk-payroll-init'},'*',[transferPort]);transferPort=null;
     }catch{job.finish(manual('sandbox-unavailable'));}
    },{once:true});
    doc.body.append(frame);
   }catch{job.finish(manual('sandbox-unavailable'));}
  });
 }
 return {read,cancel};
}
