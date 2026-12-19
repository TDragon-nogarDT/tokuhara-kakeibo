// Node simulation of the actual UI handlers, not a browser/Android verification.
import assert from 'node:assert/strict';
const handlers=new Map(),elements=new Map();
for(const id of ['prepare','download','folder','restore','summary','handoff','result']){
 elements.set(id,{disabled:id==='download'||id==='folder'||id==='restore',value:'',textContent:'',files:[],addEventListener:(type,fn)=>handlers.set(id+':'+type,fn)});
}
let captured,anchor;
globalThis.window={addEventListener(){}};
globalThis.document={getElementById:id=>elements.get(id),body:{appendChild(){}},createElement:()=>anchor={click(){},remove(){}}};
const original=URL.createObjectURL,originalRevoke=URL.revokeObjectURL,originalTimeout=globalThis.setTimeout;
URL.createObjectURL=file=>{captured=file;return 'blob:synthetic'};
URL.revokeObjectURL=()=>{};
globalThis.setTimeout=()=>0;
try{
 await import('./check-browser-mobile-folder.mjs');
 await handlers.get('prepare:click')();
 assert.equal(elements.get('download').disabled,false);
 await handlers.get('download:click')();
 assert.match(anchor.download,/^tk-kakeibo-[0-9a-f-]{36}\.tkb$/);
 assert.equal(elements.get('restore').disabled,false);
 assert.match(elements.get('handoff').textContent,/未確認/);
 const bytes=new Uint8Array(await captured.arrayBuffer());
 assert(!new TextDecoder().decode(bytes).includes('synthetic-only'));
 elements.get('restore').files=[captured];await handlers.get('restore:change')();
 assert.match(elements.get('result').textContent,/^合格/);
 bytes[10]^=1;
 elements.get('restore').files=[new File([bytes],captured.name)];await handlers.get('restore:change')();
 assert.match(elements.get('result').textContent,/^不合格/);
 const writes=new Map();
 window.showDirectoryPicker=async options=>{
  assert.equal(options.mode,'readwrite');
  return {kind:'directory',name:'OneSyncFiles',queryPermission:async()=> 'granted',
   async getFileHandle(name,opts={}){
    if(!writes.has(name)){if(!opts.create)throw new DOMException('missing','NotFoundError');writes.set(name,new Uint8Array())}
    return {getFile:async()=>new File([writes.get(name)],name),
     createWritable:async()=>({write:async b=>writes.set(name,b.slice()),close:async()=>{},abort:async()=>{}})};
   }};
 };
 await import('./check-browser-mobile-folder.mjs?direct');
 await handlers.get('prepare:click')();
 assert.equal(elements.get('folder').disabled,false);
 await handlers.get('folder:click')();
 assert.equal(writes.size,1);
 assert.match(elements.get('handoff').textContent,/保存・復号照合済み/);
 assert.equal(elements.get('download').disabled,true);
 const [name,content]=[...writes.entries()][0];
 elements.get('restore').files=[new File([content],name)];await handlers.get('restore:change')();
 assert.match(elements.get('result').textContent,/^合格/);
 console.log('PASS: direct folder adapter, downloaded payload and readback');
 console.log('PASS: actual synthetic UI handlers, matching archive, tamper rejection (Node simulation)');
}finally{URL.createObjectURL=original;URL.revokeObjectURL=originalRevoke;globalThis.setTimeout=originalTimeout}
