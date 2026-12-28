// Exercise the actual shipped read module with synthetic dependencies only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const {readCloudState,readHouseholdRecord}=await import(pathToFileURL(path.resolve(root,'cloud-read.mjs')).href);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html.split('import { readCloudState, readHouseholdRecord, parseHouseholdMaster, readInBatches } from "./cloud-read.mjs";').length,2);
assert(html.includes('function tkCloudGetState(key){return readCloudState(key,'));
assert(html.includes('function Dt(key){const report=arguments[1]?.report===true;return readHouseholdRecord(key,'));
function rest({offline=false,token='synthetic-id',app='synthetic-app',etag='synthetic-etag',status=200,raw='value',switchAt=null,failBody=false,epoch=7,after=epoch,epochStatus=200}={}){
 const trace=[],wire=[];let uid='A',epochs=0;
 const deps={
  tkRequireReadSession(expected){trace.push('guard');if(uid!=='A'||(expected!==undefined&&expected!==uid))throw Error('session changed');return uid},
  isOffline:()=>offline,
  getAuthTok:async()=>{trace.push('id');if(switchAt==='id')uid='B';return token},
  getAppCheckTok:async()=>{trace.push('app');if(switchAt==='app')uid='B';return app},
  tkCloudPathUrl:(key,t)=>{assert.equal(key,'key');assert.equal(t,'synthetic-id');return 'https://synthetic.invalid/households/synthetic/data/key.json'},
  request:async(url,options)=>{wire.push(url);if(url==='https://synthetic.invalid/households/synthetic/data/_write_epoch_v1.json'){assert.deepEqual(options,{method:'GET',headers:{'X-Firebase-AppCheck':'synthetic-app'},cache:'no-store'});epochs++;return {ok:epochStatus===200,json:async()=>epochs===1?epoch:after};}trace.push('request');assert.equal(url,'https://synthetic.invalid/households/synthetic/data/key.json');assert.deepEqual(options,{method:'GET',headers:{'X-Firebase-ETag':'true','X-Firebase-AppCheck':'synthetic-app'},cache:'no-store'});return {ok:status===200,status,headers:{get:k=>{assert.equal(k,'ETag');return etag}},json:async()=>{trace.push('body');if(switchAt==='body')uid='B';if(failBody)throw Error('invalid JSON');return raw}}}
 };
 return {trace,wire,run:()=>readCloudState('key',deps)};
}
const valid=rest();assert.deepEqual(await valid.run(),{raw:'value',etag:'synthetic-etag',url:'https://synthetic.invalid/households/synthetic/data/key.json',appCheck:'synthetic-app',sessionUid:'A',epoch:7});
assert.deepEqual(valid.trace,['guard','id','app','guard','guard','guard','request','guard','guard','body','guard']);
assert.deepEqual(valid.wire,['https://synthetic.invalid/households/synthetic/data/_write_epoch_v1.json','https://synthetic.invalid/households/synthetic/data/key.json','https://synthetic.invalid/households/synthetic/data/_write_epoch_v1.json']);
for(const opts of [{epoch:null},{epoch:'7'},{epochStatus:403}]){const t=rest(opts);await assert.rejects(t.run);assert.deepEqual(t.wire,['https://synthetic.invalid/households/synthetic/data/_write_epoch_v1.json']);}
const raced=rest({after:8});await assert.rejects(raced.run,/別端末/);assert.equal(raced.wire.length,3);
assert.equal((await rest({raw:null}).run()).raw,null);
for(const opts of [{offline:true},{token:null},{app:null},{switchAt:'id'},{switchAt:'app'}]){
 const t=rest(opts);await assert.rejects(t.run);assert.equal(t.wire.length,0);assert(!t.trace.includes('request'));
}
for(const opts of [{etag:null},{status:403},{raw:{}},{raw:0},{raw:[]},{switchAt:'body'},{failBody:true}]){
 const t=rest(opts);await assert.rejects(t.run);assert.equal(t.trace.filter(x=>x==='request').length,1);assert.equal(t.wire.length,3);
}
function sdk({offline=false,db=true,exists=true,raw='cloud',failure=false,switchUser=false,cache='cached',reconnect=false,disconnect=false}={}){
 const trace=[],baseline=new Map(),writes=[];let uid='A',connectedOffline=offline;
 const deps={
  tkRequireReadSession(expected){trace.push('guard');if(uid!=='A'||(expected!==undefined&&uid!==expected))throw Error('session changed');return uid},
  getDb:()=>db?{}:null,tokLocalCacheKey:key=>'fb2_A_'+key,
  readSnapshot:async(_db,key)=>{trace.push('sdk');assert.equal(key,'key');if(switchUser)uid='B';if(reconnect)connectedOffline=false;if(disconnect)connectedOffline=true;if(failure)throw Error('network');return {exists:()=>exists,val:()=>raw}},
  tkSetWriteBaseline:(key,value)=>{trace.push('baseline');baseline.set(key,value)},
  writeCache:(...args)=>{trace.push('write');writes.push(args)},
  readCache:key=>{trace.push('cache');assert.equal(key,'fb2_A_key');return cache},
  isOffline:()=>connectedOffline
 };
 return {trace,baseline,writes,run:()=>readHouseholdRecord('key',deps)};
}
const online=sdk();assert.deepEqual(await online.run(),{value:'cloud'});assert.deepEqual(online.trace,['guard','sdk','guard','baseline','write']);
assert.equal(online.baseline.get('key'),'cloud');assert.deepEqual(online.writes,[['fb2_A_key','key','cloud']]);
const missing=sdk({exists:false});assert.equal(await missing.run(),null);assert.equal(missing.baseline.get('key'),null);assert(!missing.trace.includes('cache'));
for(const opts of [{failure:true},{raw:{}}]){
 const t=sdk(opts);await assert.rejects(t.run);assert(!t.trace.includes('cache'));assert.equal(t.baseline.size,0);assert.equal(t.writes.length,0);
 const off=sdk({...opts,offline:true});assert.deepEqual(await off.run(),{value:'cached',offline:true});assert.equal(off.baseline.size,0);assert.equal(off.writes.length,0);
}
const absent=sdk({offline:true,exists:false});assert.deepEqual(await absent.run(),{value:'cached',offline:true});assert.equal(absent.baseline.size,0);assert.equal(absent.writes.length,0);
for(const opts of [{offline:true},{offline:true,reconnect:true},{disconnect:true}]){
 const t=sdk(opts);assert.deepEqual(await t.run(),{value:'cloud',offline:true});assert.equal(t.baseline.size,0);assert.equal(t.writes.length,0);
 const missing=sdk({...opts,exists:false});assert.deepEqual(await missing.run(),{value:'cached',offline:true});assert.equal(missing.baseline.size,0);assert.equal(missing.writes.length,0);
}
const noDb=sdk({db:false});assert.deepEqual(await noDb.run(),{value:'cached',offline:true});assert(!noDb.trace.includes('sdk'));
assert.equal(await sdk({db:false,cache:null}).run(),null);
for(const offline of [true,false]){
 const t=sdk({offline,switchUser:true});await assert.rejects(t.run,/session changed/);assert(!t.trace.includes('cache'));assert.equal(t.baseline.size,0);assert.equal(t.writes.length,0);
}
console.log('PASS: REST read generation sandwich/auth/ETag/format and SDK read order, online errors, existing offline fallback, no stale-session cache access');
