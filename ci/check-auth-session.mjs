// Exercise bundled auth-transition and SDK read helpers with synthetic users only.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const file=process.argv[2]||'index.html';
const html=fs.readFileSync(file,'utf8');
const {writeVerifiedCache,readCachedValue}=await import(pathToFileURL(path.resolve(path.dirname(file),'local-cache.mjs')).href);
const {readHouseholdRecord}=await import(pathToFileURL(path.resolve(path.dirname(file),'cloud-read.mjs')).href);
const {createAuthSession}=await import(pathToFileURL(path.resolve(path.dirname(file),'auth-session.mjs')).href);
assert.equal(html.split('import { createAuthSession } from "./auth-session.mjs";').length,2);
function extract(a,b){
 const start=html.indexOf(a),end=html.indexOf(b,start+a.length);
 assert(start>=0&&end>start&&html.indexOf(a,start+1)===-1,'Review session test anchor: '+a);
 return html.slice(start,end);
}
const helper=extract('const tkCloudBaselines=new Map();','function tkCloudPathUrl(key,token)');
const read=extract('function Dt(key){','async function fr(key,value,{expectedEpoch}={})');
function setup({offline=false,readFailure=false,defer=false}={}){
 let active={uid:'A'},resolve,cleared=0,reads=0;
 const storage=new Map([['fb2_A_key','cached-A'],['fb2_B_key','cached-B']]);
 const ctx=vm.createContext({
  createAuthSession,writeVerifiedCache,readCachedValue,readHouseholdRecord,
  ac:()=>({auth:{currentUser:active}}),Y$:()=>({}),S0:k=>k,ic:(_db,k)=>k,
  _O:async()=>{reads++;if(readFailure)throw Error('network');if(defer)await new Promise(r=>{resolve=r;});return {exists:()=>true,val:()=>'synthetic-A'};},
  navigator:{onLine:!offline},tokLocalCacheKey:k=>active?'fb2_'+active.uid+'_'+k:null,
  clearSensitiveLocalCache:()=>{cleared++;storage.clear();},
  localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
 });
 vm.runInContext(helper+read,ctx);
 const run=expr=>vm.runInContext(expr,ctx,{timeout:1000});
 return {run,storage,setUser:uid=>{active=uid?{uid}:null;},observe:()=>run('tkObserveAuthSession(ac().auth.currentUser)'),release:()=>resolve(),cleared:()=>cleared,reads:()=>reads};
}
const normal=setup();assert.equal(normal.observe(),true);assert.equal(normal.observe(),true);
assert.equal((await normal.run('Dt("key")')).value,'synthetic-A');
assert.equal(normal.run('tkCloudBaselines.get("A:key")'),'synthetic-A');
assert.equal(normal.storage.get('fb2_A_key'),'synthetic-A');
normal.run('tkSetWriteBaseline("key","editable-baseline")');
normal.storage.set('fb2_A_key','editable-cache');
assert.equal((await normal.run('Dt("key",{report:true})')).value,'synthetic-A');
assert.equal(normal.run('tkCloudBaselines.get("A:key")'),'editable-baseline');
assert.equal(normal.storage.get('fb2_A_key'),'editable-cache');
const offline=setup({offline:true,readFailure:true});offline.observe();
assert.equal((await offline.run('Dt("key")')).value,'cached-A');
const noAuth=setup();noAuth.setUser(null);noAuth.observe();
await assert.rejects(()=>noAuth.run('Dt("key")'),/認証状態/);assert.equal(noAuth.reads(),0);
noAuth.setUser('A');assert.equal(noAuth.observe(),false);assert.equal(noAuth.cleared(),1);
const pending=setup({defer:true});pending.observe();const p=pending.run('Dt("key")');
pending.setUser('B');assert.equal(pending.observe(),false);pending.release();
await assert.rejects(()=>p,/認証状態/);assert.equal(pending.storage.size,0);assert.equal(pending.run('tkCloudBaselines.size'),0);
await assert.rejects(()=>pending.run('Dt("key")'),/認証状態/);assert.equal(pending.reads(),1);
pending.setUser('A');assert.equal(pending.observe(),false);assert.equal(pending.cleared(),1);
const beforeObserver=setup({defer:true,offline:true});beforeObserver.observe();const q=beforeObserver.run('Dt("key")');
beforeObserver.setUser('B');beforeObserver.release();await assert.rejects(()=>q,/認証状態/);
assert.equal(beforeObserver.storage.get('fb2_B_key'),'cached-B');assert.equal(beforeObserver.run('tkCloudBaselines.size'),0);
const logout=setup();logout.observe();await logout.run('Dt("key")');logout.setUser(null);
assert.equal(logout.observe(),false);assert.equal(logout.run('tkCloudBaselines.size'),0);assert.equal(logout.storage.size,0);
assert(html.includes('if(tkObserveAuthSession(re)){e(re);return;}++tkLoadSeq.current;++tkPersonalLoadSeq.current;'));
assert(html.includes('e(void 0);window.location.reload();'));
// The factory must isolate state per document and freeze before cleanup.
function isolated(initial){
 let uid=initial,cleans=0;const baselines=new Map([['old','value']]);
 const session=createAuthSession({tkCurrentUid:()=>uid,tkCloudBaselines:baselines,clearSensitiveLocalCache:()=>{cleans++;}});
 return {session,baselines,setUid:v=>{uid=v;},cleans:()=>cleans};
}
const one=isolated('A'),two=isolated('B');
assert.throws(()=>one.session.tkRequireReadSession(),/認証状態/);
assert.equal(one.session.tkObserveAuthSession({uid:'A'}),true);
assert.equal(two.session.tkObserveAuthSession({uid:'B'}),true);
assert.equal(one.session.tkRequireReadSession('A'),'A');
assert.throws(()=>one.session.tkRequireReadSession('B'),/認証状態/);
one.setUid('B');
assert.throws(()=>one.session.tkRequireReadSession(),/認証状態/);
assert.equal(one.cleans(),0);
assert.equal(one.session.tkObserveAuthSession({uid:'B'}),false);
assert.equal(one.baselines.size,0);assert.equal(one.cleans(),1);
one.setUid('A');assert.equal(one.session.tkObserveAuthSession({uid:'A'}),false);
assert.throws(()=>one.session.tkRequireReadSession(),/認証状態/);
assert.equal(one.cleans(),1);
assert.equal(two.session.tkRequireReadSession('B'),'B');
assert.equal(two.baselines.size,1);assert.equal(two.cleans(),0);
let uid='A',clears=0;
const failing=createAuthSession({tkCurrentUid:()=>uid,tkCloudBaselines:new Map(),clearSensitiveLocalCache:()=>{clears++;throw Error('synthetic cleanup failure');}});
failing.tkObserveAuthSession({uid:'A'});uid='B';
assert.throws(()=>failing.tkObserveAuthSession({uid:'B'}),/synthetic cleanup failure/);
assert.throws(()=>failing.tkRequireReadSession(),/認証状態/);
assert.equal(failing.tkObserveAuthSession({uid:'B'}),false);assert.equal(clears,1);
console.log('PASS: auth UID transition, stale SDK reads, cache/baseline cleanup, offline same-session read and document reset wiring');
