import assert from 'node:assert/strict';
import {createOneSyncRuntime} from '../onesync-panel.mjs';
let uid=null,project='tokuhara-kakeibo-staging',enabled=false,job='not-attempted',reads=0,runs=0,timer=null,retryState='none',mode='folder';
const events=new Map(),doc={visibilityState:'visible',addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k)};
const win={isSecureContext:true,crypto:{subtle:{}},indexedDB:{},showDirectoryPicker(){},navigator:{onLine:true},
 addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k),
 setInterval(fn){timer=fn;return 1},clearInterval(){timer=null}};
const runtime=createOneSyncRuntime({win,doc,getProjectId:()=>project,requireSession:()=>{if(!uid)throw Error('AUTH');return uid},getSnapshot:()=>{throw Error('should not access snapshot')},
 controllerFactory:deps=>{assert.equal(deps.getScope(),'staging:fixture');return {status:async()=>{reads++;return {configured:true,enabled,jobStatus:job,retryState,mode}},runIfDue:async()=>{runs++;job='local-verified';return {status:'local-verified'}}}}});
runtime.start();assert.equal(reads,0);assert(timer);assert(events.has('online'));assert(events.has('visibilitychange'));
uid='fixture';assert.equal((await runtime.tick()).status,'disabled');assert.equal(runs,0);
enabled=true;doc.visibilityState='hidden';assert.equal((await timer()).status,'not-ready');assert.equal(runs,0);
doc.visibilityState='visible';win.navigator.onLine=false;assert.equal((await events.get('visibilitychange')()).status,'not-ready');assert.equal(runs,0);
win.navigator.onLine=true;const result=await Promise.all([runtime.tick(),runtime.tick()]);assert.equal(result[0].status,'local-verified');assert.equal(runs,1);
assert.equal((await runtime.tick()).status,'skipped');assert.equal(runs,1);
mode='download';job='review';retryState='waiting';
assert.equal((await runtime.tick()).status,'skipped');assert.equal(runs,1);
retryState='due';win.navigator.onLine=false;await runtime.tick();assert.equal(runs,1);
win.navigator.onLine=true;doc.visibilityState='hidden';await runtime.tick();assert.equal(runs,1);
doc.visibilityState='visible';await runtime.tick();assert.equal(runs,2);
project='unknown';assert.equal((await runtime.tick()).status,'not-ready');
runtime.stop();assert.equal(events.size,0);assert.equal(timer,null);
console.log('PASS: runtime disabled, auth visibility connectivity guard, shared tick, one daily run, listener cleanup');
