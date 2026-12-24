// TEST ONLY (distinct build). All attempted operations use synthetic markers
// and a loopback address supplied by the harness, never private information.
self.addEventListener('message',async e=>{
 if(e.data?.type!=='parse'||e.ports.length!==1)return;
 const target=new TextDecoder().decode(e.data.bytes);
 const blocked=async fn=>{try{await fn();return false;}catch{return true;}};
 const results={
  opaque:self.origin==='null',domAbsent:typeof document==='undefined'&&typeof window==='undefined',
  localStorageAbsent:typeof localStorage==='undefined',
  fetchBlocked:await blocked(()=>fetch(target,{method:'POST',body:'synthetic-marker'})),
  xhrBlocked:await blocked(()=>new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('POST',target);x.onload=resolve;x.onerror=reject;x.send('synthetic-marker');})),
  importBlocked:await blocked(()=>import(target)),
  indexedDbBlocked:await blocked(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('synthetic-only');r.onsuccess=resolve;r.onerror=reject;})),
  cacheBlocked:await blocked(()=>caches.open('synthetic-only')),
  evalBlocked:await blocked(()=>eval('1+1')),
  functionBlocked:await blocked(()=>new Function('return 1')()),
 };
 e.ports[0].postMessage(results);self.close();
});
