// Execute the real bundled monthly save/acknowledgement handlers and REST module.
// Synthetic storage, data, auth, and requests only; no network or household data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.',html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const mod=await import(pathToFileURL(path.resolve(root,'month-cas.mjs')).href);
const integrity=await import(pathToFileURL(path.resolve(root,'month-integrity.mjs')).href);
const receipt=await import(pathToFileURL(path.resolve(root,'receipt-integrity.mjs')).href);
const split=await import(pathToFileURL(path.resolve(root,'split-integrity.mjs')).href);
const finance=await import(pathToFileURL(path.resolve(root,'finance-core.mjs')).href);
const extract=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+a.length);assert(i>=0&&j>i&&html.indexOf(a,i+1)===-1,a);return html.slice(i,j)};
const refresh=extract('tkRefreshMonthPending=month=>{',',Gu=async()=>{');
const handlers=extract('tkResolveMonthPending=async()=>{',',vN=async()=>');
const wiring=extract('async function tkWithMonthLock(month,work){','// Full restoration must be atomic');
const month='2026-12',initial=JSON.stringify({variableExpenses:[],fixedOverrides:{}}),entry={name:'synthetic expense',date:'2026-12-01',method:'test',total:100,tocchan:50,sae:50};
let ids=0,idClock=1700000000000;
class TestDate extends Date{static now(){return ++idClock}}
function storage(){
 const data=new Map();
 return {data,fail:false,failWrite:false,get length(){if(this.fail)throw Error('storage unavailable');return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem(k,v){if(this.fail||this.failWrite)throw Error('quota exceeded');data.set(k,v)},removeItem:k=>data.delete(k)};
}
function server(raw=initial){return {raw,etag:1,puts:0,gets:0,mode:'success',readback:false,wire:[]};}
function lockManager(){
 const held=new Set();
 return {async request(name,options,callback){
  assert.equal(options.mode,'exclusive');assert.equal(options.ifAvailable,true);
  if(held.has(name))return callback(null);
  held.add(name);try{return await callback({name})}finally{held.delete(name)}
 }};
}
function setup({db=server(),store=storage(),uid='A',confirm=true,locks=lockManager(),putGate=null,closed=false}={}){
 let active=uid,pending='',visible=JSON.parse(db.raw),cacheWrites=0,confirms=0,notices=[],guardCalls=0;
 const base={current:{month,raw:db.raw}},busy={current:false},seq={current:1};
 const deps={
  ...mod,tkValidateJointMonthChange:integrity.validateJointMonthChange,tkCreateVersionedMonth:integrity.createVersionedMonth,
  C:month,D:visible,R:{},tkAssertMaster:()=>{},$:false,tkSelectedMonth:{current:month},tkAssertMonthOpen:async()=>{if(closed)throw Error('締め済み')},t:{email:'test@example.invalid'},tkMonthLoaded:base,tkMonthBusy:busy,tkLoadSeq:seq,
  tkRequireReadSession(expected){guardCalls++;if(!active||active!==uid||(expected!==undefined&&expected!==active))throw Error('auth switched');return active},
  navigator:{onLine:true,locks},getAuthTok:async()=>'synthetic',getAppCheckTok:async()=>'synthetic',
  Yue:{databaseURL:'https://synthetic.invalid'},S0:m=>'households/synthetic/data/'+m,pr:m=>m,
  fetch:async(url,{method,headers,body,cache})=>{
    const root='https://synthetic.invalid/households/synthetic/data',query='?auth=synthetic';assert.equal(cache,'no-store');assert.equal(headers['X-Firebase-AppCheck'],'synthetic');
    db.wire.push([url,method]);
    if(url===root+'/_write_epoch_v1.json'+query){assert.equal(method,'GET');assert.equal(headers['X-Firebase-ETag'],undefined);return {ok:true,json:async()=>db.etag};}

    if(method==='GET'){
      assert.equal(url,root+'/'+month+'.json'+query);assert.equal(headers['X-Firebase-ETag'],'true');db.gets++;
      if(db.readback&&db.mode==='readback-lost')throw Error('readback disconnected');
      if(db.readback&&db.mode==='readback-changed'){db.raw=JSON.stringify({variableExpenses:[{id:'other'}]});db.etag++;}
      return {ok:true,status:200,headers:{get:()=>String(db.etag)},json:async()=>db.raw};
    }
    assert.equal(url,root+'.json'+query);assert.equal(method,'PATCH');assert.equal(headers['if-match'],undefined);const patch=JSON.parse(body);assert.deepEqual(Object.keys(patch).sort(),['_write_epoch_v1',month].sort());assert.equal(typeof patch[month],'string');db.puts++;if(putGate)await putGate;
    assert.equal(store.data.size>0,true,'journal must exist before PATCH');
    if(db.mode==='conflict'||patch._write_epoch_v1!==db.etag+1)return {ok:false,status:403};
    if(!['no-commit-lost','no-commit-500','no-commit-403'].includes(db.mode)){db.raw=patch[month];db.etag=patch._write_epoch_v1}
    db.readback=true;
    if(db.mode==='auth-switched')active='B';
    if(db.mode.endsWith('-lost')&&db.mode!=='readback-lost')throw Error('network lost');
    if(db.mode.endsWith('-500'))return {ok:false,status:500};
    if(db.mode==='no-commit-403')return {ok:false,status:403};
    return {ok:true,status:200};
  },
  Date:TestDate,localStorage:store,crypto:{randomUUID:()=>String(++ids)},tokLocalCacheKey:()=>null,writeMonthCache:()=>{cacheWrites++},
  W:()=>{},O:v=>{visible=v;ctx.D=v},Yr:(msg,type)=>notices.push({msg,type}),setTkMonthPending:v=>pending=v,
  i:()=>'',r:()=>{},fr:async()=>{},le:()=>{},Rm:x=>x,pi:async()=>{confirms++;return typeof confirm==='function'?confirm(db,store):confirm},
  q:null,U:v=>{ctx.q=v},X:{current:null},clearTimeout:()=>{},setTimeout:()=>0
 };
 const ctx=vm.createContext(deps);
 vm.runInContext(wiring+';const '+refresh+','+handlers+';',ctx);
 const run=expr=>vm.runInContext(expr,ctx);
 const add=()=>run('pN('+JSON.stringify(entry)+')');
 return {db,store,base,add,resolve:()=>run('tkResolveMonthPending()'),refresh:()=>run('tkRefreshMonthPending(C)'),pending:()=>pending,
  cacheWrites:()=>cacheWrites,visible:()=>visible,confirms:()=>confirms,notices,guardCalls:()=>guardCalls,changeUid:v=>active=v,run};
}
const count=t=>JSON.parse(t.db.raw).variableExpenses.length;
{const t=setup({closed:true});await assert.rejects(t.add,/締め済み/);assert.equal(t.db.puts,0);assert.equal(t.store.data.size,0);}
for(const mode of ['success','commit-lost','commit-500']){
 const t=setup();t.db.mode=mode;await t.add();assert.equal(count(t),1);assert.equal(t.db.puts,1);assert.equal(t.db.gets,2);assert.equal(t.store.data.size,0);assert.equal(t.cacheWrites(),1);
 assert.equal(t.visible().variableExpenses.length,1);assert.equal(t.pending(),'');assert.equal(t.db.etag,2);assert.deepEqual(t.db.wire.map(x=>x[1]),['GET','GET','GET','PATCH','GET','GET','GET']);
}
for(const mode of ['no-commit-lost','no-commit-500','readback-lost','readback-changed']){
 const t=setup();t.db.mode=mode;
 await assert.rejects(t.add,/保存結果が未確定/);assert.equal(t.db.puts,1);assert.equal(t.cacheWrites(),0);assert.equal(t.store.data.size,1);assert.equal(t.pending(),'pending');
 assert.deepEqual([...t.store.data.values()],['1']);assert(![...t.store.data.keys()].join('').includes(entry.name));
 await assert.rejects(t.add,/保存結果が未確定/);assert.equal(t.db.puts,1);
 t.db.mode='success';t.db.readback=false;
 // A fresh VM models reload: the storage journal survives, the displayed baseline is current.
 const refreshed=setup({db:t.db,store:t.store});refreshed.refresh();assert.equal(refreshed.pending(),'pending');
 await assert.rejects(refreshed.add,/保存結果が未確定/);assert.equal(t.db.puts,1);
 const before=count(t);await refreshed.resolve();assert.equal(refreshed.confirms(),1);assert.equal(t.db.puts,1);assert.equal(refreshed.pending(),'');assert.equal(t.store.data.size,0);assert.equal(count(t),before);
 // User explicitly chooses to record a NEW entry after verifying the previous one.
 await refreshed.add();assert.equal(count(t),before+1);assert.equal(t.db.puts,2);
}
{
 for(const mode of ['conflict','no-commit-403']){const t=setup();t.db.mode=mode;await assert.rejects(t.add,/別端末/);assert.equal(t.db.puts,1);assert.equal(t.db.gets,1);assert.equal(t.store.data.size,0);assert.equal(count(t),0);assert.equal(t.db.etag,1);}
}
{
 const t=setup();t.db.mode='auth-switched';await assert.rejects(t.add,/保存結果が未確定/);assert.equal(t.db.puts,1);assert.equal(t.db.gets,1);assert.equal(t.cacheWrites(),0);assert.equal(t.store.data.size,1);
}
{
 const t=setup();t.store.fail=true;await assert.rejects(t.add,/storage unavailable/);assert.equal(t.db.puts,0);assert.equal(t.pending(),'unavailable');
 const quota=setup();quota.store.failWrite=true;await assert.rejects(quota.add,/保存確認記録を作成できません/);assert.equal(quota.db.puts,0);
}
{
 const t=setup();t.db.mode='readback-lost';await assert.rejects(t.add);t.db.mode='success';t.db.readback=false;
 const cancel=setup({db:t.db,store:t.store,confirm:false});await cancel.resolve();assert.equal(t.store.data.size,1);assert.equal(t.db.puts,1);
 const changed=setup({db:t.db,store:t.store,confirm:db=>{db.raw=initial;db.etag++;return true}});await changed.resolve();assert.equal(t.store.data.size,1);assert.equal(t.db.puts,1);assert.match(changed.notices.at(-1).msg,/更新されました/);
 const foreign=setup({db:t.db,store:t.store,uid:'B'});foreign.refresh();assert.equal(foreign.pending(),''); // no cross-account inspection
}
{
 const t=setup();t.db.mode='readback-lost';await assert.rejects(t.add);t.db.mode='success';t.db.readback=false;
 const stale=setup({db:t.db,store:t.store,confirm:(_db,store)=>{store.setItem('tk_month_pending_v1:A:2026-12:newer','1');return true}});
 await stale.resolve();assert.equal(t.store.data.size,2);assert.equal(t.db.puts,1);assert.match(stale.notices.at(-1).msg,/状態が変わりました/);
}
assert(html.includes('onClick:tkResolveMonthPending'));
assert(html.includes('tkMonthLoaded.current={month,raw};tkRefreshMonthPending(month);'));
assert(html.includes('window.addEventListener("storage",refresh);'));
console.log('PASS: verified joint-month save outcomes; persistent lock after uncertain PATCH/readback, reload/retry blocked, explicit read-only acknowledgement, auth/ETag/storage guards');

{
 const db=server(),store=storage(),locks=lockManager();let release;
 const gate=new Promise(r=>release=r);
 const a=setup({db,store,locks,putGate:gate}),b=setup({db,store,locks});
 const saving=a.add();
 while(!db.puts)await new Promise(r=>setImmediate(r));
 try{
  await b.resolve();assert.equal(b.confirms(),0);assert.match(b.notices.at(-1).msg,/別タブ/);
  assert.equal(store.data.size,1);
  await assert.rejects(b.add,/別タブ/);assert.equal(db.puts,1);
 }finally{release();await saving}
 assert.equal(store.data.size,0);assert.equal(count(a),1);
}
{
 const t=setup({locks:{}});await assert.rejects(t.add,/対応していません/);assert.equal(t.db.puts,0);
}
console.log('PASS: shared browser lock rejects concurrent save and acknowledgement, unsupported browser fails closed');

{
 const row={...entry,id:'a',tocchan:29.5,sae:70.5};
 const verify=(prev,next)=>integrity.validateJointMonthChange(month,JSON.stringify({variableExpenses:prev}),{variableExpenses:next});
 assert.equal(verify([], [row]).duplicate,null);
 assert.equal(verify([row],[{...row,memo:'changed'}]).duplicate,null);
 for(const patch of [{date:'2026-12-32'},{date:''},{date:'2026-11-30'},{tocchan:30},{sae:null},{total:NaN}])
   assert.throws(()=>verify([row],[{...row,...patch}]));
 const other={...row,id:'b',name:'different'};
 assert.equal(verify([row,other],[row,{...row,id:'b'}]).duplicate.id,'b');
 assert.equal(verify([row,other],[other]).duplicate,null);
 const t=setup({confirm:false});
 await t.add();
 await assert.rejects(t.add,/重複/);
 assert.equal(t.confirms(),1);assert.equal(t.db.puts,1);assert.equal(t.store.data.size,0);
 const approved=setup({db:t.db,confirm:true});
 await approved.add();assert.equal(approved.confirms(),1);assert.equal(count(approved),2);
}
console.log('PASS: duplicate cancellation/approval, date and share guards');

// Exercise the actual shared-expense form's initialization, reconciliation and save
// handlers (not the legacy finance-core payload builder), then the actual monthly
// CAS handlers and history reader. No UI click simulation, AI, or external network.
const form=html.slice(html.indexOf('function Ede('),html.indexOf('const onAiCat=async()=>',html.indexOf('function Ede('))+'const onAiCat=async'.length);
const fextract=(a,b)=>{const i=form.indexOf(a),j=form.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return form.slice(i,j)};
const formCode=fextract('const[items,setItems]=A.useState(', 'const[dt,setDt]=A.useState(').replace('const[items,setItems]','let[items,setItems]')+
 fextract('const getActualAmt=row=>{','const total=items.reduce(')+
 fextract('const getSp=row=>{','const onSn=')+
 fextract('const applyReceiptDiff=async','const onAiCat=async');

function expenseForm(t,{item=null,rows,target='315',date=month+'-03',income=false,settled=false,allowAdjustment=true,name='synthetic receipt'}={}){
 let closed=0,notices=[],prompts=0,saved=0,ctx;
 const deps={propItem:item,propMonth:month,receiptTotal:target,dt:date,isIncome:income,sn:name,mt:'とっくん',spfl:false,settled,
  tkDateMatchesMonth:receipt.dateMatchesMonth,tkParseReceiptTotal:receipt.parseReceiptTotal,tkReceiptDelta:receipt.receiptDelta,tkReconcileReceiptRows:receipt.reconcileReceiptRows,
  tkReceiptAdjustmentName:receipt.RECEIPT_ADJUSTMENT_NAME,tkAllocateAdjustment:split.allocateAdjustment,tkComputeShares:split.computeShares,
  A:{useState:init=>[rows??init(),value=>vm.runInContext('items=nextItems',Object.assign(ctx,{nextItems:value}))]},
  Yr:(msg,type)=>notices.push({msg,type}),pi:async()=>{prompts++;return allowAdjustment},
  propOnSave:async payload=>{saved++;return t.run(item?'yN('+JSON.stringify(item.id)+','+JSON.stringify(payload)+')':'pN('+JSON.stringify(payload)+')')},propOnClose:()=>closed++
 };
 ctx=vm.createContext(deps);vm.runInContext(formCode,ctx);
 return {reconcile:()=>vm.runInContext('applyReceiptDiff()',ctx),save:()=>vm.runInContext('doSave()',ctx),rows:()=>vm.runInContext('JSON.stringify(items)',ctx),closed:()=>closed,saved:()=>saved,prompts:()=>prompts,notices};
}
const fixtureRows=[
 {id:1,name:'food',amt:'100',tax:'8',cat:'food',sub:'snacks',sp:'half'},
 {id:2,name:'daily',amt:'200',tax:'10',cat:'daily',sp:'custom',tc:'0',sa:'220'},
 {id:3,name:'discount',amt:'-15',tax:'inc',cat:'food',sp:'half'}
];
{
 const t=setup(),f=expenseForm(t,{rows:fixtureRows});
 await f.save();assert.equal(t.db.puts,0);assert.equal(f.closed(),0);assert.match(f.notices.at(-1).msg,/一致/);
 await f.reconcile();assert.equal(await f.save(),true);assert.equal(f.closed(),0);assert.equal(t.db.puts,1);
 const before=JSON.parse(t.db.raw),row=before.variableExpenses[0];
 assert.equal(row.total,315);assert.equal(row.tocchan,47);assert.equal(row.sae,268);assert.equal(row.items.length,4);assert.equal(row.receiptTotal,315);
 assert.equal(row.items[0].subcategory,"snacks");assert.equal(row.items[1].tocchan,0);assert.equal(row.items[1].sae,220);assert.equal(row.items[3].name,receipt.RECEIPT_ADJUSTMENT_NAME);
 const master={advanceTransfer:230000,fixedExpenses:[],subscriptions:[],savings:[]};
 let summary=finance.calculateHouseholdTotals(master,before);
 assert.equal(summary.variable.total,315);assert.equal(summary.interPerson,268);
 // Edit only name/settled state using the real saved-item initializer.
 const edit=expenseForm(t,{item:row,name:'synthetic receipt edited',settled:true});
 assert.equal(await edit.save(),true);assert.equal(edit.closed(),0);
 const edited=JSON.parse(t.db.raw),editedRow=edited.variableExpenses[0];
 assert.equal(editedRow.id,row.id);assert.equal(editedRow.total,315);
 assert.deepEqual(editedRow.items,row.items);assert.equal(finance.calculateHouseholdTotals(master,edited).interPerson,0);
 await t.run('gN('+JSON.stringify(row.id)+')');const deleted=JSON.parse(t.db.raw);assert.equal(deleted.variableExpenses.length,0);
 assert.equal(finance.calculateHouseholdTotals(master,deleted).variable.total,0);
 const history=integrity.listHistoricalMonthStates(deleted);
 assert.deepEqual(history[0].state.variableExpenses,[editedRow]);assert.deepEqual(history[1].state.variableExpenses,[row]);assert.deepEqual(history[2].state.variableExpenses,[]);
 await t.run('mN()');assert.deepEqual(JSON.parse(t.db.raw).variableExpenses,[editedRow]);
 assert.equal(t.db.puts,4);assert.equal(t.store.data.size,0);assert.equal(t.cacheWrites(),4);
}
{
 const t=setup(),f=expenseForm(t,{rows:fixtureRows,target:'999',allowAdjustment:false});await f.reconcile();assert.equal(f.prompts(),1);await f.save();assert.equal(t.db.puts,0);
 const invalid=expenseForm(t,{rows:[{...fixtureRows[1],sa:'221'}],target:''});await invalid.save();assert.equal(t.db.puts,0);
 const wrongMonth=expenseForm(t,{rows:fixtureRows,target:'',date:'2027-01-01'});await wrongMonth.save();assert.equal(t.db.puts,0);
 const income=expenseForm(t,{rows:fixtureRows,target:'',income:true});await income.save();assert.equal(t.db.puts,0,'multi-item income must never silently drop rows');assert.equal(income.closed(),0);
 const single=expenseForm(t,{rows:[fixtureRows[0]],target:'',income:true});await single.save();assert.equal(t.db.puts,1);assert.equal(JSON.parse(t.db.raw).variableExpenses[0].total,-108);
}
console.log('PASS: actual shared form receipt/tax/zero shares, reconciliation, CAS add/edit/delete/undo, history, settlement and invalid input safeguards');
