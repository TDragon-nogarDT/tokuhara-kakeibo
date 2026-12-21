// Browser IndexedDB state for local backup, separate from the application's financial data.
// Scope must be supplied by trusted current Firebase UID + environment. Never share between accounts.
const check=(ok,code)=>{if(!ok)throw Error(code)};
const safeScope=s=>typeof s==='string'&&/^(staging|production):[A-Za-z0-9_-]{1,128}$/.test(s);
const ticketOk=t=>t&&/^[0-9a-f-]{36}$/.test(t.id)&&/^[0-9a-f]{64}$/.test(t.sha256);
const equalTicket=(a,b)=>a?.id===b?.id&&a?.sha256===b?.sha256;
const slotOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
export async function openLocalBackupStore({scope,indexedDB=globalThis.indexedDB}){
 check(safeScope(scope)&&indexedDB,'LOCAL_STATE_UNAVAILABLE');
 const db=await new Promise((resolve,reject)=>{
  const r=indexedDB.open('tk-local-backup-v1',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('jobs');r.result.createObjectStore('settings')};
  r.onsuccess=()=>resolve(r.result);r.onerror=r.onblocked=()=>reject(Error('LOCAL_STATE_UNAVAILABLE'));
 });
 db.onversionchange=()=>db.close();
 function operate(name,mode,operation){
  return new Promise((resolve,reject)=>{
   let tx,result;
   try{tx=db.transaction(name,mode);operation(tx.objectStore(name),x=>{result=x})}
   catch{try{tx?.abort()}catch{}reject(Error('LOCAL_STATE_UNAVAILABLE'));return}
   tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(Error('LOCAL_STATE_UNAVAILABLE'));
  });
 }
 function update(slot,fn){
  check(slotOk(slot),'INVALID_SLOT');
  return operate('jobs','readwrite',(os,done)=>{
   const k=scope+':'+slot,r=os.get(k);
   r.onsuccess=()=>{try{const next=fn(r.result);if(next===false){done(false);return}os.put(next,k);done(true)}catch{try{os.transaction.abort()}catch{}}};
  });
 }
 return {
  claim:(slot,method='folder')=>{check(['folder','download'].includes(method),'INVALID_MODE');return update(slot,old=>old?false:{status:'claimed',ticket:null,...(method==='download'?{method}:{})})},
  record:(slot,ticket)=>update(slot,old=>old?.status==='claimed'&&old.ticket===null&&ticketOk(ticket)?{...old,ticket}:false),
  finish:(slot,outcome)=>update(slot,old=>{
   if(old?.status!=='claimed'||!['local-verified','download-requested','review'].includes(outcome.status))return false;
   if(outcome.status==='download-requested'&&old.method!=='download'||outcome.status==='local-verified'&&old.method==='download')return false;
   if(['local-verified','download-requested'].includes(outcome.status)&&(!ticketOk(outcome.ticket)||!equalTicket(old.ticket,outcome.ticket)))return false;
   if(old.ticket&&!equalTicket(old.ticket,outcome.ticket))return false;
   // Do not store arbitrary error message, raw Firebase data, or recovery secret.
   const phase=['capture','encrypt','record','write','verify','finish'].includes(outcome.phase)?outcome.phase:null;
   return {status:outcome.status,ticket:old.ticket,phase:outcome.status==='review'?phase:null,...(old.method==='download'?{method:'download'}:{})};
  }),
  async rememberSetup({key,handle,confirmedRecovery,remember}){
   check(remember===true&&confirmedRecovery===true&&key?.type==='secret'&&key.extractable===false&&key.algorithm?.name==='HKDF'&&
    key.usages.length===1&&key.usages.includes('deriveKey')&&handle?.kind==='directory'&&handle.name==='Tokuhara-Kakeibo-Backup','SETUP_CONFIRMATION_REQUIRED');
   return operate('settings','readwrite',(os,done)=>{const r=os.get(scope);r.onsuccess=()=>{if(r.result!==undefined){done(false);return}const created=os.add({key,handle,enabled:true},scope);created.onsuccess=()=>done(true)}});
  },
  getJob:slot=>{check(slotOk(slot),'INVALID_SLOT');return operate('jobs','readonly',(os,done)=>{const r=os.get(scope+':'+slot);r.onsuccess=()=>done(r.result??null)})},
  setMode:mode=>{check(['folder','download'].includes(mode),'INVALID_MODE');return operate('settings','readwrite',(os,done)=>{const r=os.get(scope);r.onsuccess=()=>{const old=r.result;if(!old||old.enabled===true||old.downloadEnabled===true){done(false);return}os.put({...old,mode,enabled:false,downloadEnabled:false},scope);done(true)}})},
  setEnabled:enabled=>{check(typeof enabled==='boolean','INVALID_ENABLED');return operate('settings','readwrite',(os,done)=>{const r=os.get(scope);r.onsuccess=()=>{if(!r.result){done(false);return}os.put(r.result.mode==='download'?{...r.result,enabled:false,downloadEnabled:enabled}:{...r.result,enabled,downloadEnabled:false},scope);done(true)}})},
  getLastVerified:()=>operate('jobs','readonly',(os,done)=>{
   const r=os.openCursor(IDBKeyRange.bound(scope+':',scope+':\uffff'),'prev');r.onsuccess=()=>{const cursor=r.result;if(!cursor){done(null);return}if(['local-verified','download-verified'].includes(cursor.value.status)&&ticketOk(cursor.value.ticket)){done(String(cursor.key).slice(scope.length+1));return}cursor.continue()};
  }),
  getLatestDownload:()=>operate('jobs','readonly',(os,done)=>{
   const r=os.openCursor(IDBKeyRange.bound(scope+':',scope+':\uffff'),'prev');r.onsuccess=()=>{const c=r.result;if(!c){done(null);return}const job=c.value;if(job.method==='download'&&['download-requested','download-verified'].includes(job.status)&&ticketOk(job.ticket)){done({slot:String(c.key).slice(scope.length+1),job});return}c.continue()};
  }),
  confirmDownload:(slot,ticket)=>update(slot,old=>old?.method==='download'&&['download-requested','download-verified'].includes(old.status)&&ticketOk(ticket)&&equalTicket(old.ticket,ticket)?{...old,status:'download-verified'}:false),
  // Date/status only. Never expose tickets, filenames, encryption keys or financial data.
  getHistory:(from,to)=>{
   check(slotOk(from)&&slotOk(to)&&from<=to&&Number.isFinite(Date.parse(from))&&Number.isFinite(Date.parse(to))&&Date.parse(to)-Date.parse(from)<=731*86400000,'INVALID_HISTORY_RANGE');
   return operate('jobs','readonly',(os,done)=>{
    const rows=[],r=os.openCursor(IDBKeyRange.bound(scope+':'+from,scope+':'+to),'prev');
    r.onsuccess=()=>{const cursor=r.result;if(!cursor){done(rows);return}
     const slot=String(cursor.key).slice(scope.length+1),job=cursor.value;
     if(slotOk(slot))rows.push({slot,status:['local-verified','download-requested','download-verified'].includes(job?.status)&&ticketOk(job.ticket)?job.status:job?.status==='claimed'?'claimed':'review'});
     cursor.continue();
    };
   });
  },
  getSetup:()=>operate('settings','readonly',(os,done)=>{const r=os.get(scope);r.onsuccess=()=>done(r.result??null)}),
  clearSetup:()=>operate('settings','readwrite',(os,done)=>{const r=os.delete(scope);r.onsuccess=()=>done(true)}),
  close:()=>db.close()
 };
}

