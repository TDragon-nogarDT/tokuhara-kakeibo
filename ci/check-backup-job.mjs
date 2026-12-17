import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {manifest} from './backup-generation.mjs';
import {dailyBackupJob} from './backup-job.mjs';
import {tkValidateBackupData as validate,tkRestoreDeepEqual as equal} from '../backup-integrity.mjs';
const capturedAt='2026-12-18T00:00:00.000Z',t=Date.parse(capturedAt);
const data={'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),
 'tokuhara-month-2026-12-v2':JSON.stringify({variableExpenses:[]})};
const bytes=Buffer.from(JSON.stringify({households:{tokuhara_family_v1:{data}}}));
const prior=manifest({schemaVersion:1,_version:2,_date:'2026-12-17T00:00:00.000Z',...data},validate);
const setup=mode=>{
 let claimed=false,reserved=null,finished=null,uploads=0,reads=0,captures=0;
 const files=new Map(),notices=[],keys=new Map();
 const deps={now:()=>t+60000,validate,equal,
  capture:async()=>{captures++;return{bytes,capturedAt:mode==='stale'?'2026-12-15T00:00:00.000Z':capturedAt}},
  wrapKey:async key=>{const id=randomBytes(32);keys.set(id.toString('hex'),Buffer.from(key));return id},
  unwrapKey:async id=>Buffer.from(keys.get(id.toString('hex'))),
  ledger:{
   claim:async slot=>{assert.equal(slot,'2026-12-18');if(mode==='ledger-offline')throw Error('private');if(claimed)return{status:'already-claimed'};claimed=true;
    return {status:'claimed',id:'synthetic-claim',previousManifest:mode==='first'?null:prior}},
   recordTicket:async(slot,claim,ticket)=>{if(mode==='ticket-error')return false;reserved=ticket;return true},
   finish:async(slot,claim,result)=>{if(mode==='commit-error')return false;assert(!finished);finished=result;return true}
  },
  createOnly:async(id,archive)=>{uploads++;assert.equal(reserved.id,id);files.set(id,Buffer.from(archive));if(mode==='lost-response')throw Error('private upload URL')},
  readExact:async id=>{reads++;const b=Buffer.from(files.get(id));if(mode==='corrupt')b[0]^=1;return b},
  notify:async notice=>{notices.push(notice);assert(!JSON.stringify(notice).includes('private'));assert(!JSON.stringify(notice).includes('tokuhara-month'));if(mode==='ledger-offline')throw Error('offline')}
 };
 return {deps,stats:()=>({claimed,reserved,finished,uploads,reads,captures,notices})}
};
let fixture=setup('ok');
const results=await Promise.all([dailyBackupJob(fixture.deps),dailyBackupJob(fixture.deps)]);
assert.deepEqual(results.map(r=>r.status).sort(),['skipped','verified']);
assert.equal(fixture.stats().uploads,1);assert.equal(fixture.stats().reads,1);assert.equal(fixture.stats().finished.status,'verified');
fixture=setup('first');assert.equal((await dailyBackupJob(fixture.deps)).status,'review');assert.equal(fixture.stats().notices.length,1);
for(const [mode,phase,uploads] of [['stale','capture',0],['ticket-error','record-ticket',0],['lost-response','upload',1],['corrupt','verify',1],['commit-error','commit',1]]){
 fixture=setup(mode);const result=await dailyBackupJob(fixture.deps);
 assert.equal(result.status,'failed');assert.equal(result.phase,phase);assert.equal(fixture.stats().uploads,uploads);
 assert.equal(fixture.stats().notices.length,1);assert.equal((await dailyBackupJob(fixture.deps)).status,'skipped');
 assert.equal(fixture.stats().uploads,uploads);
}
fixture=setup('ledger-offline');const result=await dailyBackupJob(fixture.deps);
assert.equal(result.status,'failed');assert.equal(result.notificationOk,false);assert.equal(fixture.stats().captures,0);
console.log('PASS: one daily claim, pre-upload ticket, read-back validation, initial review, no blind retries, sanitized failure notification');
