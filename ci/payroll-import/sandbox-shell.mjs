// Build input only. The generated isolated HTML gets a fixed inline script
// hash, no server calls, and is accepted only in an opaque sandbox frame.
const sources=__SOURCES__;
const MAX=10*1024*1024;
let used=false;
const kinds=['salary','bonus','withholding'];
if(window.origin==='null'&&window.parent!==window){
 addEventListener('message',function init(event){
  if(used||event.source!==parent||event.origin!==new URL(document.URL).origin||event.data?.type!=='tk-payroll-init'||event.ports.length!==1)return;
  used=true;removeEventListener('message',init);
  const port=event.ports[0];
  let worker,workerPort,timer;const urls=[];
  function dispose(){clearTimeout(timer);worker?.terminate();workerPort?.close();for(const url of urls)URL.revokeObjectURL(url);port.close();}
  function finish(result){try{port.postMessage(result);}finally{dispose();}}
  function blob(source){const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));urls.push(url);return url;}
  port.onmessage=({data})=>{
   port.onmessage=null;
   if(data?.type!=='parse'||!(data.bytes instanceof ArrayBuffer)||data.bytes.byteLength<5||data.bytes.byteLength>MAX||!kinds.includes(data.kind)){finish({status:'manual',reason:'file-size-or-type'});return;}
   try{
    const entry=blob(sources);
    worker=new Worker(entry);
    worker.onerror=event=>{event.preventDefault();finish({status:'manual',reason:'sandbox-unavailable'});};
    const channel=new MessageChannel();workerPort=channel.port1;
    workerPort.onmessage=({data})=>finish(data);
    workerPort.onmessageerror=()=>finish({status:'manual',reason:'sandbox-unavailable'});
    timer=setTimeout(()=>finish({status:'manual',reason:'timeout'}),14000);
    worker.postMessage({type:'parse',kind:data.kind,bytes:data.bytes},[data.bytes,channel.port2]);
   }catch{finish({status:'manual',reason:'sandbox-unavailable'});}
  };
  port.onmessageerror=()=>finish({status:'manual',reason:'sandbox-unavailable'});
  port.postMessage({status:'ready'});
 });
}
