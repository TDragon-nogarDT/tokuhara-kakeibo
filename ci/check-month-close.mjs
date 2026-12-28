// Actual bundled month-lock guards and toggle; synthetic cloud and UI only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {mayLeavePayrollDraft} from '../payroll-feature.mjs';
import {tkRestoreDeepEqual} from '../backup-integrity.mjs';
import {recurringForMonth} from '../personal-recurring.mjs';
const html=fs.readFileSync(path.join(process.argv[2]||'.','index.html'),'utf8');
const extract=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i);return html.slice(i,j)};
const guard=extract('function tkDecodeClosedMonths(raw){','function Ka(){');
const toggle=extract('vN=async()=>{',',xN=async F=>');
const month='2026-12',prior='2026-11',future='2027-01',key='tokuhara-locked-v1';
function setup(raw='[]'){
 const records=new Map([[key,raw]]),writes=[],notices=[],messages=[];
 let fail=false,cancel=false,afterConfirm,active='u';
 const R={fixedExpenses:[],subscriptions:[],savings:[],advanceTransfer:1000},y={tocchan:{income:100,expenses:[]},sae:{income:0,expenses:[]}},ja='tokuhara-master-v2',x=(m,p)=>'personal_'+m+'_'+p;
 const baselines=new Map([[ja,JSON.stringify(R)],[x(month,'tocchan'),JSON.stringify(y.tocchan)],[x(month,'sae'),JSON.stringify(y.sae)]]);
 const captures=[];
 const deps={tkAssertMaster:()=>{},mayLeavePayrollDraft,Yh:key,ja,x,R,y,tkRestoreDeepEqual,tkCloudBaselines:baselines,tkWriteBaselineKey:k=>k,writeVerifiedCache:()=>{},tokLocalCacheKey:k=>k,v:()=>{},O:()=>{},pr:m=>'tokuhara-month-'+m+'-v2',Xo:m=>m,eN:()=>month,recurringForMonth,tkAssetActive:(a,m)=>(!a.startMonth||a.startMonth<=m)&&(!a.endMonth||m<a.endMonth),
  async tkCloudGetState(k){if(fail)throw Error('network error');return {raw:records.get(k)??null,sessionUid:active,epoch:7}},
  tkRequireReadSession(uid){if(uid!==undefined&&active!==uid)throw Error('auth changed');return active},
  C:month,t:{uid:'u'},ee:new Set(raw&&raw.startsWith('[')?JSON.parse(raw):[]),tkCloseKnown:true,s:true,tkCloseBusy:{current:false},tkMonthBusy:{current:false},tkPersonalBusy:{current:false},tkMonthLoaded:{current:{month,raw:null}},tkPersonalLoadedMonth:{current:month},tkPersonalWriteMonth:{current:month},tkSelectedMonth:{current:month},$:false,b:false,tkMonthPending:'',tkCloseSeq:{current:0},
  tkWithMonthLock:async(m,work)=>work(),monthSaveMarkers:()=>[],localStorage:{},tkSetWriteBaseline:(k,raw)=>assert.equal(raw,records.get(k)??null),
  async fr(k,v,opts){assert.equal(opts.expectedEpoch,7);writes.push([k,v]);records.set(k,v)},
  async saveCurrentMonthClose(args){args.checkContext();assert.equal(args.currentMonth(),month);captures.push(args.expected);const v=JSON.stringify([...new Set([...JSON.parse(records.get(key)),month])].sort());writes.push([key,v]);records.set(key,v);return {[key]:v}},pi:async msg=>{messages.push(msg);afterConfirm?.();return !cancel},Yr:m=>notices.push(m),
  ge:v=>{ctx.ee=v},setTkCloseKnown:v=>{ctx.tkCloseKnown=v},setTkCloseWorking:v=>{ctx.working=v}};
 const ctx=vm.createContext(deps);
 vm.runInContext(guard+';const '+toggle+';',ctx);
 const run=src=>vm.runInContext(src,ctx);
 return{records,writes,notices,messages,captures,ctx,run,toggle:()=>run('vN()'),fail:()=>{fail=true},cancel:()=>{cancel=true},onConfirm:fn=>{afterConfirm=fn},setUid:u=>{active=u}};
}
let t=setup();
assert.deepEqual(Array.from(t.run('tkDecodeClosedMonths(null)')),[]);
for(const bad of ['{}','"text"','["2026-13"]','[1]','invalid'])assert.throws(()=>t.run('tkDecodeClosedMonths('+JSON.stringify(bad)+')'));
await t.run('tkAssertMonthOpen("2026-12")');
await t.toggle();assert.deepEqual(t.writes,[[key,'["2026-12"]']]);assert.match(t.messages[0],/給与が0円または未入力/);assert.equal(t.captures.length,1);assert.equal(t.captures[0]['tokuhara-month-'+month+'-v2'],null);
await assert.rejects(t.run('tkAssertMonthOpen("2026-12")'),/締め済み/);
await t.run('tkAssertMonthOpen("2026-11")');
await t.toggle();assert.deepEqual(t.writes[1],[key,'[]']);
t=setup('["2026-11"]');await t.toggle();assert.deepEqual(JSON.parse(t.writes[0][1]),[prior,month]);await t.toggle();assert.deepEqual(JSON.parse(t.writes[1][1]),[prior]);
t=setup();t.ctx.mayLeavePayrollDraft=()=>false;await t.toggle();assert.equal(t.writes.length,0);assert.equal(t.messages.length,0);
t=setup();t.cancel();await t.toggle();assert.equal(t.writes.length,0);
t=setup();t.onConfirm(()=>t.records.set(key,'["2026-11"]'));await t.toggle();assert.equal(t.writes.length,0);assert.equal(t.ctx.tkCloseKnown,false);
t=setup();t.onConfirm(()=>t.ctx.tkSelectedMonth.current=prior);await t.toggle();assert.equal(t.writes.length,0);
t=setup();t.onConfirm(()=>t.setUid('other'));await t.toggle();assert.equal(t.writes.length,0);
t=setup();t.fail();await t.toggle();assert.equal(t.writes.length,0);await assert.rejects(t.run('tkAssertMonthOpen("2026-12")'),/network/);
t=setup();t.records.set(key,'{}');await assert.rejects(t.run('tkAssertMonthOpen("2026-12")'),/形式/);
t=setup();t.ctx.tkMonthPending='pending';await t.toggle();assert.equal(t.writes.length,0);
t=setup();t.ctx.C=future;await t.toggle();assert.equal(t.writes.length,0);
t=setup('["2026-12"]');
const change=(before,after)=>t.run('tkGuardMasterChange('+JSON.stringify(before)+','+JSON.stringify(after)+')');
await assert.rejects(change({fixedExpenses:[]},{fixedExpenses:[{id:'x',total:100}]}),/締め済み/);
await change({budgets:{}},{budgets:{food:100}});
await assert.rejects(change({personalRecurring:{tocchan:[]}},{personalRecurring:{tocchan:[{id:'x',total:100}]}}),/締め済み/);
await change({personalRecurring:{tocchan:[]}},{personalRecurring:{tocchan:[{id:'x',total:100}]},_personalRecurringStartMonths:{tocchan:{x:future}}});
await assert.rejects(t.run('tkGuardAssetMasterChange({accounts:[]},{accounts:[{id:"a",startMonth:"2026-12"}]})'),/締め済み/);
await t.run('tkGuardAssetMasterChange({accounts:[]},{accounts:[{id:"a",startMonth:"2027-01"}]})');
t=setup('["2026-11"]');
t.records.set('tokuhara-month-'+prior+'-v2',JSON.stringify({_masterSnapshot:{fixedExpenses:[]}}));
await change({fixedExpenses:[]},{fixedExpenses:[{id:'x',total:100}]});
t.records.delete('tokuhara-month-'+prior+'-v2');
await assert.rejects(change({fixedExpenses:[]},{fixedExpenses:[{id:'x',total:100}]}),/締め済み/);
// Every direct monthly write uses a fresh lock check, not merely hidden buttons.
assert(html.includes('await tkAssertMonthOpen(month);\n    if(tkMonthLoaded.current!==baseline'));
assert(html.includes('const closeState=await tkAssertMonthOpen(month);\n  if(month!==tkSelectedMonth.current'));
assert(html.includes('const closeState=await tkAssertMonthOpen(match[1]);return fr(key'));
assert(html.includes('expectedEpoch:closeState.epoch'));
assert(html.includes('expectedEpoch:lockEpoch'));
assert(html.includes('readOnly:tkMonthReadOnly'));
assert(html.includes('u.jsx(TkMonthCloseControl,{month:C'));
assert(!html.includes('onToggleLock:vN'));
console.log('PASS: existing lock compatibility, close/reopen, cancellation, conflicts, changed month/auth, unknown/offline rejection, master impact and real write-path wiring');
