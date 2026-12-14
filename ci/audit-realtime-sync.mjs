// Diagnostic reproduction of existing defects, NOT a passing synchronization acceptance test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
const html=fs.readFileSync(path.join(process.argv[2]||'.','index.html'),'utf8');
function extract(a,b){
 const i=html.indexOf(a),j=html.indexOf(b,i+a.length);
 assert(i>=0&&j>i&&html.indexOf(a,i+1)===-1,'Review audit anchor '+a);
 return html.slice(i,j);
}
const paths=extract('function v1(t){','function Rm(t){');
const effect=extract('A.useEffect(()=>{if(!t||!D)return;const F=ac();',',A.useEffect(()=>{t&&Notification.permission');
assert(html.includes('readSnapshot:(db,key)=>_O(ic(db,S0(key)))'));
assert(html.includes('const path=S0(pr(month)).split("/")'));
const month='2026-12',initial={variableExpenses:[{id:'a',total:100}],fixedOverrides:{}};
function setup(){
 let callback,cleanup,unsubscribed=false,subscribedPath,display=structuredClone(initial),updates=0,uid='test-a';
 const baseline={current:{month,raw:JSON.stringify(initial)}};
 const db={};
 const ctx=vm.createContext({
  A:{useEffect(fn){cleanup=fn()}},t:{uid},D:structuredClone(initial),C:month,S1:null,
  ac:()=>({db,auth:{currentUser:{uid}}}),pr:m=>'tokuhara-month-'+m+'-v2',
  ic:(d,p)=>{assert.equal(d,db);subscribedPath=p;return {}},
  Sle:(_ref,fn)=>{callback=fn;return()=>{unsubscribed=true}},
  tkMonthLoaded:baseline,W:()=>{},O:v=>{display=v;updates++},
  Notification:{permission:'denied'},setTimeout:()=>0
 });
 vm.runInContext(paths+';'+effect,ctx);
 return {
  path:subscribedPath,expected:vm.runInContext('S0(pr(C))',ctx),
  emit:value=>callback({val:()=>JSON.stringify(value)}),
  updates:()=>updates,display:()=>display,baseline,
  stop:()=>cleanup(),unsubscribed:()=>unsubscribed,
  changeUid:()=>{uid='test-b'}
 };
}
const edited={variableExpenses:[{id:'a',total:200}],fixedOverrides:{}};
const deleted={variableExpenses:[],fixedOverrides:{}};
const appended={variableExpenses:[{id:'a',total:100},{id:'b',total:300}],fixedOverrides:{}};
let t=setup();
assert.notEqual(t.path,t.expected);
console.log('REPRODUCED: read/write and subscription paths differ');
t.emit(appended);
assert.equal(t.updates(),0);
console.log('REPRODUCED: first subscription event ignored even if newer than loaded baseline');
t=setup();t.emit(initial);t.emit(edited);t.emit(deleted);
assert.equal(t.updates(),0);
assert.equal(t.baseline.current.raw,JSON.stringify(initial));
console.log('REPRODUCED: same-count edit and deletion ignored');
t.emit(appended);
assert.equal(t.updates(),1);
assert.equal(t.baseline.current.raw,JSON.stringify(appended));
console.log('OBSERVED: append replaces display and CAS baseline without a protected read');
t=setup();t.emit(initial);t.changeUid();t.emit(appended);
assert.equal(t.updates(),1);
console.log('REPRODUCED IN MOCK: callback has no UID guard before changing display/baseline');
t=setup();t.emit(initial);t.stop();assert(t.unsubscribed());t.emit(appended);
assert.equal(t.updates(),1);
console.log('REPRODUCED IN MOCK: cleanup calls unsubscribe but callback itself has no inactive guard');
console.log('DIAGNOSTIC COMPLETE: known defects reproduced using the shipped effect; actual Firebase delivery and permissions untested');
