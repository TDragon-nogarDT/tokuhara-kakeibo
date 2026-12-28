// Synthetic transport, actual current-month close planner and conflict guards.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {syntheticAcceptance} from './synthetic-acceptance.mjs';
const root=process.argv[2]||'.';
const {planCurrentMonthClose,saveCurrentMonthClose}=await import(pathToFileURL(path.resolve(root,'cloud-save.mjs')).href);
const {listHistoricalMonthStates}=await import(pathToFileURL(path.resolve(root,'month-integrity.mjs')).href);
const f=syntheticAcceptance(),month=f.month,jk='tokuhara-month-'+month+'-v2',ak='personal_'+month+'_tocchan',bk='personal_'+month+'_sae',lk='tokuhara-locked-v1',mk='tokuhara-master-v2';
const old={fixedExpenses:f.master.fixedExpenses,subscriptions:[],savings:f.master.savings,advanceTransfer:10000,unknown:'preserved'};
const master={...f.master,fixedExpenses:f.master.fixedExpenses.map(row=>({...row,total:12000,tocchan:6000,sae:6000})),personalRecurring:{...f.master.personalRecurring,tocchan:f.master.personalRecurring.tocchan.map(row=>({...row,total:2000}))}};
const joint={...f.joint,_masterSnapshot:old,unknown:{keep:true}},a={...f.personalA,_recurringSnapshot:f.master.personalRecurring.tocchan,unknown:'preserved'},b={...f.personalB,_recurringSnapshot:[]};
const expected={[mk]:JSON.stringify(master),[jk]:JSON.stringify(joint),[ak]:JSON.stringify(a),[bk]:JSON.stringify(b),[lk]:'["2026-11"]'};
const plan=planCurrentMonthClose(month,expected,'2026-12-28T00:00:00.000Z');
assert.deepEqual(Object.keys(plan).sort(),[jk,ak,lk].sort());
const nextJoint=JSON.parse(plan[jk]),nextA=JSON.parse(plan[ak]);
assert.deepEqual(nextJoint._masterSnapshot,{...old,fixedExpenses:master.fixedExpenses});
assert.deepEqual(listHistoricalMonthStates(nextJoint)[0].state,joint);
assert.deepEqual(nextJoint.variableExpenses,joint.variableExpenses);
assert.deepEqual(nextA,{...a,_recurringSnapshot:master.personalRecurring.tocchan});
assert.deepEqual(JSON.parse(plan[lk]),['2026-11',month]);
assert.deepEqual(planCurrentMonthClose(month,{...expected,[jk]:plan[jk],[ak]:plan[ak]}),{[lk]:plan[lk]});
const missing=planCurrentMonthClose(month,{...expected,[jk]:null,[ak]:null});
assert.deepEqual(JSON.parse(missing[jk]).variableExpenses,[]);
assert.deepEqual(JSON.parse(missing[ak]),{income:0,expenses:[],_recurringSnapshot:master.personalRecurring.tocchan});
for(const changes of [{[mk]:null},{[jk]:'{}'},{[ak]:'{}'},{[lk]:'{}'},{[lk]:JSON.stringify([month])},{[mk]:JSON.stringify({...master,advanceTransfer:null})}]){
 assert.throws(()=>planCurrentMonthClose(month,{...expected,...changes}));
}
function setup(options={}){
 const records=new Map(Object.entries({...f.data,...expected})),calls=[],before=new Map(records);
 let epoch=7,uid='uid',now=month,committed=false;
 const args={month,expected,uid,checkContext:()=>{if(options.changedContext)throw Error('context changed')},currentMonth:()=>now};
 const deps={
  tkRequireReadSession(expectedUid){if(uid!==expectedUid)throw Error('auth changed');return uid},
  async tkCloudGetState(key){
   if(options.readError&&!committed)throw Error('read error');
   if(options.readbackError&&committed)throw Error('readback error');
   if(options.authChanged&&key===ak)uid='other';
   if(options.rollover&&key===ak)now='2027-01';
   return{raw:options.changed===key&&!committed?'different':options.readbackChanged===key&&committed?'different':records.get(key)??null,epoch:options.epochChanged===key&&!committed?epoch+1:epoch,etag:'test',appCheck:'synthetic',sessionUid:uid,url:'https://synthetic.invalid/households/test/data/'+key+'.json?auth=synthetic'};
  },
  async request(url,req){
   calls.push(req);assert.equal(url,'https://synthetic.invalid/households/test/data.json?auth=synthetic');assert.equal(req.method,'PATCH');
   assert.deepEqual(req.headers,{'Content-Type':'application/json','X-Firebase-AppCheck':'synthetic'});
   const delta=JSON.parse(req.body);assert.equal(delta._write_epoch_v1,epoch+1);
   assert.deepEqual(Object.keys(delta).sort(),[jk,ak,lk,'_write_epoch_v1'].sort());
   if(options.reject)return{ok:false,status:403};
   for(const [k,v] of Object.entries(delta))if(k!=='_write_epoch_v1')records.set(k,v);
   committed=true;epoch++;
   if(options.network)throw Error('network');
   return{ok:true,status:200};
  }
 };
 return{records,calls,before,run:()=>saveCurrentMonthClose(args,deps)};
}
let t=setup();
const result=await t.run();assert.equal(t.calls.length,1);
for(const [key,value] of t.before)assert.equal(t.records.get(key),result[key]??value,key+' must be preserved except snapshots and lock');
for(const options of [{changed:mk},{changed:ak},{changed:lk},{epochChanged:ak},{readError:true},{authChanged:true},{changedContext:true},{rollover:true}]){
 t=setup(options);await assert.rejects(t.run);assert.equal(t.calls.length,0);assert.deepEqual(t.records,t.before);
}
t=setup({reject:true});await assert.rejects(t.run,/HTTP 403/);assert.equal(t.calls.length,1);assert.deepEqual(t.records,t.before);
for(const options of [{network:true},{readbackError:true},{readbackChanged:jk}]){
 t=setup(options);await assert.rejects(t.run,/再送せず/);assert.equal(t.calls.length,1);
 assert.equal(t.records.get(lk),plan[lk]);assert.equal(JSON.parse(t.records.get(jk))._masterSnapshot.fixedExpenses[0].total,12000);
}
console.log('PASS: current month snapshot/lock atomic patch, unchanged legacy data, empty records, history, same-epoch guards, no retries and uncertain outcome');
