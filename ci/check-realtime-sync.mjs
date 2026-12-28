// Exercise actual bundled effect with synthetic snapshots and guard transitions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
const html=fs.readFileSync(path.join(process.argv[2]||'.','index.html'),'utf8');
function extract(a,b){
 const i=html.indexOf(a),j=html.indexOf(b,i+a.length);
 assert(i>=0&&j>i&&html.indexOf(a,i+1)===-1,'Review sync anchor '+a);
 return html.slice(i,j);
}
const paths=extract('function v1(t){','function Rm(t){');
const effect=extract('A.useEffect(()=>{\n  if(!t||!D||tkMonthLoaded.current.month!==C)return;',',A.useEffect(()=>{t&&Notification.permission');
const month='2026-12',initial={variableExpenses:[{id:'a',total:100}],fixedOverrides:{}},raw=JSON.stringify(initial);
function setup({signedIn=true,loaded=true,uid='test-a',baselineRaw=raw,dbAvailable=true}={}){
 let callback,cleanup,unsubscribed=false,subscribedPath,activeUid=uid,notices=[];
 const baseline={current:{month:loaded?month:null,raw:baselineRaw}},seq={current:1};
 const display=structuredClone(initial),db={};
 const ctx=vm.createContext({
  A:{useEffect(fn){cleanup=fn()}},t:signedIn?{uid}:null,D:display,C:month,
  ac:()=>dbAvailable?{db}:null,pr:m=>'tokuhara-month-'+m+'-v2',
  ic:(d,p)=>{assert.equal(d,db);subscribedPath=p;return {}},
  Sle:(_ref,fn)=>{callback=fn;return()=>{unsubscribed=true}},
  tkMonthLoaded:baseline,tkLoadSeq:seq,
  tkRequireReadSession(expected){if(!activeUid||activeUid!==expected)throw Error('session');return activeUid},
  W:v=>notices.push(v),O:()=>{throw Error('unexpected display mutation')},
  localStorage:{setItem(){throw Error('unexpected cache write')}},
  fetch(){throw Error('unexpected read/write')}
 });
 vm.runInContext(paths+';'+effect,ctx);
 return {path:subscribedPath,emit:v=>callback({val:()=>v}),notices,display,baseline,seq,stop:()=>cleanup(),unsubscribed:()=>unsubscribed,changeUid:v=>{activeUid=v},subscribed:()=>!!callback};
}
const expected='households/tokuhara_family_v1/data/tokuhara-month-2026-12-v2';
const changes=[
 JSON.stringify({variableExpenses:[{id:'a',total:200}],fixedOverrides:{}}),
 JSON.stringify({variableExpenses:[],fixedOverrides:{}}),
 JSON.stringify({variableExpenses:[{id:'a',total:100},{id:'b',total:200}],fixedOverrides:{}}),
 JSON.stringify({...initial,fixedOverrides:{f:{total:500}}}),null,'bad JSON',{bad:true}
];
for(const changed of changes){
 const t=setup();assert.equal(t.path,expected);
 const baseline=t.baseline.current;
 t.emit(changed); // first event must not be discarded
 assert.equal(t.notices.length,1);assert.match(t.notices[0],/変更.*再読み込み/);
 assert.equal(t.baseline.current,baseline);assert.equal(baseline.raw,raw);assert.deepEqual(t.display,initial);
 t.stop();assert(t.unsubscribed());
}
let t=setup();t.emit(raw);assert.equal(t.notices.length,0);
t.emit(changes[0]);assert.equal(t.notices.length,1);
t.baseline.current={month,raw:changes[0]};t.emit(changes[0]);assert.equal(t.notices.length,1);
t=setup({baselineRaw:null});t.emit(null);assert.equal(t.notices.length,0);t.emit(raw);assert.equal(t.notices.length,1);
for(const invalidate of [t=>t.changeUid('test-b'),t=>t.changeUid(null),t=>{t.seq.current++},t=>{t.baseline.current={month:'2027-01',raw:null}},t=>t.stop()]){
 t=setup();invalidate(t);t.emit(changes[0]);assert.equal(t.notices.length,0);
}
for(const options of [{signedIn:false},{loaded:false},{dbAvailable:false},{uid:null}])assert.equal(setup(options).subscribed(),false);
assert(html.includes('const month=C,seq=++tkLoadSeq.current,uid=t?.uid,startedOnline=navigator.onLine;\n  W("");tkMasterProof.current=null;'));
assert(html.includes('if(current.raw!==baseline.raw)throw Error('));
assert(html.includes('if(tkMonthLoaded.current!==baseline||baseline.month!==month)throw Error('));
assert(html.includes('await saveVerifiedMonthCasState(current,encoded,{storage:localStorage,makeId:()=>crypto.randomUUID(),tkRequireReadSession,put:tkPutMonthCasState,read:tkGetMonthCasState});'));
assert(html.includes('if(tkMonthLoaded.current===baseline){tkMonthLoaded.current={month,raw:encoded};W("");O(nextProtected);}'));
assert(html.indexOf('await saveVerifiedMonthCasState(current,encoded')<html.indexOf('if(tkMonthLoaded.current===baseline){tkMonthLoaded.current={month,raw:encoded};W("");O(nextProtected);}'));
console.log('PASS: correct household subscription path; first/edit/delete/append/fixed/malformed changes notify only; same raw ignored; UID, sequence and unsubscribe guards; no baseline/display/cache writes; CAS guards retained');
