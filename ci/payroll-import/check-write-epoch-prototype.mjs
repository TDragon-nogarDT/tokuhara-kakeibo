import assert from 'node:assert/strict';
import {WRITE_EPOCH as k,prepareEpochWrite,epochRulePredicate,modelEpochRule} from './write-epoch-prototype.mjs';
const master='tokuhara-master-v2',person='personal_2026-12_tocchan',ledger='tokuhara-test-ledger';
const initial={[k]:0,[master]:'{}',[person]:'old',[ledger]:'history'};
const allow=(current,target,authorized=true)=>modelEpochRule({authorized,current,target});
const changed={...initial,[person]:'new'};
assert(!allow(initial,changed),'legacy leaf write keeps epoch');
assert(!allow(initial,{...initial,[person]:'restored'}),'legacy root restore preserves epoch');
assert(!allow(initial,{[master]:'{}'}),'legacy root replacement removes epoch');
assert(!allow(initial,null),'delete root');
assert(!allow(initial,{...initial,[k]:-1}),'rollback');
assert(!allow(initial,{...initial,[k]:2}),'skip');
const next=prepareEpochWrite(initial,changed);
assert(allow(initial,next));assert.equal(next[ledger],initial[ledger]);
assert.equal(initial[k],0);assert.equal(changed[k],0);assert(!allow(initial,next,false));
assert(!allow(next,next),'repeat old request');
assert(!allow(next,changed),'legacy writes after new write');
for(const bad of [{},{...initial,[k]:null},{...initial,[k]:-1},{...initial,[k]:0.1},{...initial,[k]:Number.MAX_SAFE_INTEGER}])assert.throws(()=>prepareEpochWrite(bad,changed));
assert.throws(()=>prepareEpochWrite(initial,{...changed,[k]:40}));
assert.throws(()=>prepareEpochWrite(initial,{[person]:'new'}));
assert(epochRulePredicate().includes("newData.child('_write_epoch_v1').val() === data.child('_write_epoch_v1').val() + 1"));
// Expose its precise limitation: authorized code that increments the epoch can
// still remove history. The model cannot be claimed as immutable storage.
assert(allow(initial,{[master]:'{}',[k]:1}),'authorized arbitrary root mutation remains possible');
console.log('PASS: synthetic legacy-write barrier model, root deletion/rollback denial, new write, auth model and explicit authorized history-removal limitation. NOT Firebase rules execution.');
