import assert from 'node:assert/strict';
import {createOneSyncRuntime} from '../onesync-panel.mjs';
const today='2026-12-20';
let project='tokuhara-kakeibo-staging',uid='fixture',job='local-verified',last=today,configured=true,enabled=true,permission='granted',online=true,readError=false,accessError=false,runResult='local-verified',runs=0,reads=0,checks=0,timer=null,resolveAccess=null;
const events=new Map(),doc={visibilityState:'visible',addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k)};
const win={isSecureContext:true,crypto:{subtle:{}},indexedDB:{},showDirectoryPicker(){throw Error('No picker')},navigator:{get onLine(){return online}},addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k),setInterval(fn,ms){assert.equal(ms,60000);timer=fn;return 1},clearInterval(){timer=null}};
const runtime=createOneSyncRuntime({win,doc,getProjectId:()=>project,requireSession:()=>{if(!uid)throw Error('AUTH');return uid},getSnapshot(){throw Error('Unexpected snapshot')},controllerFactory:deps=>({status:async()=>{reads++;if(readError)throw Error('IDB');return {configured,enabled,jobStatus:job,slot:today,lastVerifiedSlot:last}},folderAccess:async()=>{checks++;if(accessError)throw Error('PERMISSION');if(resolveAccess)return new Promise(r=>{resolveAccess=r});return {permission}},runIfDue:async()=>{assert(online);runs++;if(runResult==='local-verified'){job=runResult;last=today}else if(runResult==='review')job=runResult;return {status:runResult}}})});
const notices=[];const off=runtime.subscribeHealth(()=>notices.push(runtime.getHealth()));const bad=runtime.subscribeHealth(()=>{throw Error('UI error')});
assert.equal(notices.length,0);assert.equal(reads,0);await runtime.tick();assert.equal(runtime.getHealth(),null);assert.equal(runs,0);
// A restored directory handle can return prompt after reload even though today's
// encrypted file was already verified. Neither a new capture nor a warning is needed.
const beforeChecks=checks;
for(const p of ['prompt','denied','unknown']){permission=p;await runtime.tick();assert.equal(runtime.getHealth(),null)}
assert.equal(checks,beforeChecks);assert.equal(runs,0);
accessError=true;await runtime.tick();assert.equal(runtime.getHealth(),null);accessError=false;
// A fresh day must still alert, even while offline; no saved-today false success.
job='not-attempted';last='2026-12-19';online=false;permission='prompt';
await runtime.tick();assert.match(runtime.getHealth(),/許可待ち/);
permission='denied';await runtime.tick();assert.match(runtime.getHealth(),/権限/);const same=notices.length;await runtime.tick();assert.equal(notices.length,same);
accessError=true;await runtime.tick();assert.match(runtime.getHealth(),/権限状態を確認できません/);accessError=false;
enabled=false;await runtime.tick();assert.equal(runtime.getHealth(),null);enabled=true;configured=false;enabled=false;const count=checks;await runtime.tick();assert.equal(checks,count);assert.equal(runtime.getHealth(),null);configured=true;enabled=true;
permission='granted';online=false;job='not-attempted';last='2026-12-19';assert.equal((await runtime.tick()).status,'not-ready');assert.match(runtime.getHealth(),/オフライン/);assert.equal(runs,0);
last='2026-12-17';await runtime.tick();assert.match(runtime.getHealth(),/3 日/);
online=true;last='2026-12-19';const [a,b]=await Promise.all([runtime.tick(),runtime.tick()]);assert.equal(a.status,'local-verified');assert.deepEqual(a,b);assert.equal(runs,1);assert.equal(runtime.getHealth(),null);
job='not-attempted';last='2026-12-19';runResult='review';await runtime.tick();assert.match(runtime.getHealth(),/要確認/);const after=runs;await runtime.tick();assert.equal(runs,after);
job='claimed';await runtime.tick();assert.match(runtime.getHealth(),/中断/);job='local-verified';last='2026-12-21';await runtime.tick();assert.match(runtime.getHealth(),/未来/);
last=today;readError=true;await runtime.tick();assert.match(runtime.getHealth(),/点検できません/);readError=false;await runtime.tick();assert.equal(runtime.getHealth(),null);
job='not-attempted';last='2026-12-19';runResult='state-unavailable';await runtime.tick();assert.match(runtime.getHealth(),/本日の端末保存を確認できません/);job='local-verified';last=today;
// Permission is granted while an earlier scheduler check is still in flight.
job='not-attempted';last='2026-12-19';runResult='setup-required';permission='prompt';resolveAccess=true;
const stale=runtime.tick();for(let i=0;i<20&&typeof resolveAccess!=='function';i++)await Promise.resolve();
assert.equal(typeof resolveAccess,'function');
const afterGrant=runtime.refreshAfterPermission();permission='granted';runResult='local-verified';
resolveAccess({permission:'prompt'});resolveAccess=null;await stale;
assert.equal((await afterGrant).status,'local-verified');assert.equal(runtime.getHealth(),null);
const verifiedRuns=runs;permission='prompt';await runtime.tick();assert.equal(runs,verifiedRuns);assert.equal(runtime.getHealth(),null);
// No old scope result can surface while the async permission check is pending.
job='not-attempted';last='2026-12-19';online=false;permission='denied';await runtime.tick();assert(runtime.getHealth());uid='other';assert.equal(runtime.getHealth(),null);resolveAccess=true;const pending=runtime.tick();await Promise.resolve();await Promise.resolve();assert.equal(typeof resolveAccess,'function');uid='third';resolveAccess({permission:'denied'});resolveAccess=null;await pending;assert.equal(runtime.getHealth(),null);
await runtime.tick();assert.match(runtime.getHealth(),/権限/);doc.visibilityState='hidden';const old=reads;await runtime.tick();assert.equal(runtime.getHealth(),null);assert.equal(reads,old);doc.visibilityState='visible';
await runtime.tick();runtime.start();assert(timer&&events.has('offline')&&events.has('online')&&events.has('visibilitychange'));runtime.stop();assert.equal(runtime.getHealth(),null);await Promise.resolve();await Promise.resolve();assert.equal(events.size,0);assert.equal(timer,null);
off();bad();console.log('PASS: scoped in-app health, offline/local-only inspection, deduplication, save outcome, stale/permission/failure state, no new capture, no old-scope notice, listener cleanup');
