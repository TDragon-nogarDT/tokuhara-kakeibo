// Actual app loader and report loader, synthetic data only; no Firebase or user data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
const root=process.argv[2]||'.';
const {parseHouseholdMaster,readInBatches}=await import(pathToFileURL(path.resolve(root,'cloud-read.mjs')).href);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const a=html.indexOf('Gu=async()=>{'),b=html.indexOf(',hN=async()=>{',a);
assert(a>=0&&b>a);
const master={fixedExpenses:[],subscriptions:[],savings:[],advanceTransfer:5000};
const raw=JSON.stringify(master),month='2026-12',months=Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0'));
const joint=JSON.stringify({fixedOverrides:{},variableExpenses:[]});
function setup({bad=null,offline=false,initMissing=false}={}){
 let writes=0,reads=[],active=0,peak=0;
 const ctx=vm.createContext({C:month,D:null,t:{uid:'u'},ja:'master',$d:{},Yt:months,tkCalendarMonth:month,tkSelectedMonth:{current:month},tkLoadSeq:{current:0},tkReportLoadSeq:{current:0},tkReportSourceData:{current:null},tkMasterProof:{current:null},tkMonthLoaded:{current:null},parseHouseholdMaster,readInBatches,
  navigator:{onLine:!offline},console:{error(){},warn(){}},pr:m=>m,
  tkRequireReadSession:uid=>{assert.equal(uid,'u');return 'u';},Rm:x=>x,W(){},setTkMasterError:m=>{ctx.masterError=m},setTkMonthReadError:m=>{ctx.monthError=m},setTkMonthPending(){},z(){},I:m=>{ctx.R=m},O:m=>{ctx.D=m},tkRefreshMonthPending(){},le(){},Yr(){},ae:v=>{ctx.loading=v},Ee:v=>{ctx.report=v},setTkReportRecords:v=>{ctx.recorded=v},setTkReportErrors:v=>{ctx.errors=v},
  fr:async()=>{writes++},
  Dt:async(k,opts)=>{reads.push([k,opts]);active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,10));active--;if(k==='master'){if(bad==='throw')throw Error('network');if(bad==='missing')return null;return {value:bad==='malformed'?'{}':raw,offline}}if(k==='tokuhara-init-v2')return initMissing?null:{value:'1'};if(bad==='history'&&k==='2026-06')throw Error('network');return {value:joint,offline}}
 });
 vm.runInContext('const '+html.slice(a,b)+';',ctx);
 return {ctx,run:expr=>vm.runInContext(expr,ctx),writes:()=>writes,reads,peak:()=>peak};
}
for(const bad of ['throw','missing','malformed']){
 const t=setup({bad,initMissing:true});await t.run('Gu()');assert.equal(t.ctx.masterError,month);assert.equal(t.ctx.D,null);assert.equal(t.ctx.tkMasterProof.current,null);assert.equal(t.writes(),0);
}
const offline=setup({offline:true,initMissing:true});await offline.run('Gu()');assert(offline.ctx.D);assert.equal(offline.ctx.tkMasterProof.current,null);assert.equal(offline.writes(),0);
const t=setup({bad:'history'});await t.run('Gu()');assert.equal(t.ctx.tkMasterProof.current.raw,raw);assert.equal(t.peak(),2);assert.equal(t.reads.length,2);assert(!t.reads.some(([key])=>key==="tokuhara-init-v2"));
await t.run('fN()');assert.equal(t.reads.length,13);assert.equal(t.peak(),4);assert.equal(t.ctx.recorded['2026-06'],undefined);assert.deepEqual(Array.from(t.ctx.errors),['2026-06']);assert.equal(t.writes(),0);assert(t.reads.slice(2).every(([k,opts])=>opts.report&&k!==month));
assert(html.includes('tkSetWriteBaseline:report?()=>{}:tkSetWriteBaseline'));
assert(html.includes('writeCache:report?()=>{}:'));
assert(html.includes('tkAssertMaster();\n    const next={...F,_masterSnapshot:'));
assert(html.includes('tkAssertMaster();let finalRe={...next,_recurringSnapshot:'));
for(const bad of [null,{value:'null'},{value:'{}'},{value:JSON.stringify({...master,advanceTransfer:null})}])assert.throws(()=>parseHouseholdMaster(bad));
let started=0;const cancelled=await readInBatches(Array.from({length:10}),4,async()=>++started,()=>started<4);assert.equal(cancelled,null);assert.equal(started,4);
// Synthetic timing is illustrative, not a phone or Firebase network measurement.
const list=Array.from({length:25},(_,i)=>i),delay=()=>new Promise(r=>setTimeout(r,15));
const begin=performance.now();for(const item of list)await delay(item);const serial=performance.now()-begin;
const parallelBegin=performance.now();await readInBatches(list,4,delay);const parallel=performance.now()-parallelBegin;
console.log('PASS: master failure/cache-only refuses financial writes; 2 parallel initial reads, no empty legacy initialization; history errors excluded, selected read reused; cancellation; synthetic 25 reads: '+Math.round(serial)+' ms serial / '+Math.round(parallel)+' ms bounded');
