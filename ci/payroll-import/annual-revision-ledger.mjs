// Prototype only. No UI integration, cloud adapter, migration or release flag.
// Store one immutable revision per root key. Old restore merges unknown keys;
// therefore a genuine older app-generated backup cannot remove later revisions.
import {annualKey,emptyAnnual,validateAnnual} from './annual-core.mjs';
const prefix='tokuhara-payroll-annual-ledger-';
const ok=(condition,message='年次履歴の形式が不正です')=>{if(!condition)throw Error(message);};
const hashRe=/^[0-9a-f]{64}$/;
const maxRevision=999999;
const keyPrefix=(year,person)=>{annualKey(year,person);return prefix+String(year)+'-'+person+'-r';};
export const ledgerKey=(year,person,revision)=>{
 ok(Number.isSafeInteger(revision)&&revision>=1&&revision<=maxRevision);
 return keyPrefix(year,person)+String(revision).padStart(6,'0')+'-v1';
};
const hash=async(raw,subtle)=>{
 const digest=await subtle.digest('SHA-256',new TextEncoder().encode(raw));
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
};
export async function readAnnualLedger(data,year,person,subtle=globalThis.crypto?.subtle){
 const p=keyPrefix(year,person);ok(subtle&&data&&typeof data==='object'&&!Array.isArray(data));
 const keys=Object.keys(data).filter(k=>k.startsWith(p)).sort();
 let previous=null,record=emptyAnnual(year,person),raw=null;
 const seen=[];
 for(const key of keys){
  const revision=record.revision+1;ok(key===ledgerKey(year,person,revision),'年次履歴に欠落・不正な版があります');
  raw=data[key];ok(typeof raw==='string'&&raw.length<100000);
  const entry=JSON.parse(raw);
  ok(entry&&typeof entry==='object'&&Object.keys(entry).length===3&&entry.schema===1&&Object.hasOwn(entry,'previous')&&Object.hasOwn(entry,'record'));
  ok(entry.previous===previous,'年次履歴の連鎖が一致しません');
  record=validateAnnual(entry.record,year,person);ok(record.revision===revision);
  previous=await hash(raw,subtle);seen.push(key);
 }
 return {record,head:previous,raw,keys:seen};
}
// Caller must read the current cloud head with session checks, then create the
// exact next key using absent-value CAS, check readback, and never overwrite.
export function planAnnualAppend(head,next,year,person){
 validateAnnual(next,year,person);
 ok(head?.record?.year===year&&head?.record?.person===person&&next.revision===head.record.revision+1,'旧版からの保存を中止しました');
 ok(head.record.revision===0?head.head===null:typeof head.head==='string'&&hashRe.test(head.head));
 return {key:ledgerKey(year,person,next.revision),expectedRaw:null,raw:JSON.stringify({schema:1,previous:head.head,record:next})};
}
// A reviewed genuine backup may add missing history but may NEVER replace a
// previously known revision. Validate the complete union before any write.
export async function mergeAnnualLedger(current,incoming,year,person,subtle=globalThis.crypto?.subtle){
 const p=keyPrefix(year,person);
 const union={...current};
 for(const [key,raw] of Object.entries(incoming).filter(([k])=>k.startsWith(p))){
  ok(!Object.hasOwn(current,key)||current[key]===raw,'年次履歴の同じ版に異なる内容があります');
  union[key]=raw;
 }
 await readAnnualLedger(current,year,person,subtle);
 await readAnnualLedger(union,year,person,subtle);
 return union;
}
