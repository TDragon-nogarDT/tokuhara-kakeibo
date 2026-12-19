// Node simulation of the actual UI handlers, not a browser/Android verification.
import assert from 'node:assert/strict';
const handlers=new Map(),elements=new Map();
for(const id of ['prepare','download','restore','summary','handoff','result']){
 elements.set(id,{disabled:id==='download'||id==='restore',value:'',textContent:'',files:[],addEventListener:(type,fn)=>handlers.set(id+':'+type,fn)});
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
 console.log('PASS: actual synthetic UI handlers, matching archive, tamper rejection (Node simulation)');
}finally{URL.createObjectURL=original;URL.revokeObjectURL=originalRevoke;globalThis.setTimeout=originalTimeout}
