// Pure, offline planning helpers. No credentials, Firebase I/O or deployment.
// Accept a deliberately narrow UID-only legacy rule shape; reject unknown
// policies rather than attempting to rewrite them or broadening access.
import {WRITE_EPOCH,epochRulePredicate} from './write-epoch-prototype.mjs';
import {HISTORY_ANCHORS,isHistoryKey} from './history-anchors.mjs';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const fail=()=>{throw Error('現行のルール構造が確認できません。個別レビューが必要です');};
function uidOnly(value){
 if(typeof value!=='string')fail();
 const exp=value.replace(/\s+/g,'');
 const uid=String.raw`auth\.uid(?:===|==)(?:'[A-Za-z0-9_-]+'|"[A-Za-z0-9_-]+")`;
 if(!new RegExp(String.raw`^auth!==?null&&(?:\(${uid}(?:\|\|${uid})+\)|\(?${uid}\)?)$`).test(exp))fail();
 return value;
}
function noBypass(node){
 if(!obj(node)||Object.keys(node).some(k=>k.startsWith('$'))||['.write','.read'].some(k=>Object.hasOwn(node,k)&&node[k]!==false&&node[k]!=='false'))fail();
 // Unknown validation at an ancestor can invalidate a planned atomic write.
 if(Object.hasOwn(node,'.validate'))fail();
}
export function digestAnchorRules(readAllowed,writeAllowed){
 const oldData="root.child('households').child('tokuhara_family_v1').child('data')";
 const epochPath=oldData+".child('_write_epoch_v1')";
 const newData="newData.parent().parent().child('data')";
 const prospective=newData+".child('_write_epoch_v1')";
 const write=`(${writeAllowed}) && !data.exists() && newData.exists() && newData.hasChildren(['generation','digest']) && ${epochPath}.isNumber() && newData.child('generation').isNumber() && newData.child('generation').val() === ${epochPath}.val() + 1 && ${prospective}.val() === newData.child('generation').val() && !${oldData}.child($entry).exists() && ${newData}.child($entry).isString() && $entry.matches(/^tokuhara-payroll-(annual|detail)-ledger-[A-Za-z0-9-]+$/)`;
 return {'.read':readAllowed,'$entry':{'.write':write,generation:{'.validate':'newData.isNumber()'},digest:{'.validate':"newData.isString() && newData.val().matches(/^[a-f0-9]{64}$/)"},'$other':{'.validate':false}}};
}
export function planGuardedRules(existing){
 const root=existing,households=root?.households,family=households?.tokuhara_family_v1,legacy=family?.data;
 for(const n of [root,households,family])noBypass(n);
 if(!obj(legacy)||Object.keys(legacy).sort().join(',')!=='.read,.write'||Object.hasOwn(family,HISTORY_ANCHORS)||Object.hasOwn(family,'payroll_archive_v1'))fail();
 const read=uidOnly(legacy['.read']),write=uidOnly(legacy['.write']);
 const next=structuredClone(existing),target=next.households.tokuhara_family_v1;
 target.data['.write']=`(${write}) && ${epochRulePredicate()}`;
 target[HISTORY_ANCHORS]=digestAnchorRules(read,write);
 return next;
}
// Only a *fresh* production/staging rollout is permitted by this plan.
// Captured household dump remains private; no migration of old ledger formats.
export function planFreshEpoch(family){
 if(!obj(family)||!obj(family.data)||typeof family.data['tokuhara-master-v2']!=='string'||Object.hasOwn(family.data,WRITE_EPOCH)||Object.hasOwn(family,HISTORY_ANCHORS)||Object.hasOwn(family,'payroll_archive_v1')||Object.keys(family.data).some(k=>isHistoryKey(k)||/^(tokuhara-payroll-annual-|tokuhara-income-tax-)/.test(k)))throw Error('初期化条件不一致。データを変更しないでください');
 for(const [key,raw] of Object.entries(family.data))if(key.startsWith('personal_')){
  let record;try{record=JSON.parse(raw);}catch{throw Error('初期化条件不一致。個人費形式を確認してください');}
  if(!obj(record)||Object.hasOwn(record,'payrollDetailsV1')||Object.hasOwn(record,'payrollDetailRevisionV1'))throw Error('初期化条件不一致。既存給与内訳の個別確認が必要です');
 }
 return {path:'households/tokuhara_family_v1/data/'+WRITE_EPOCH,value:0};
}
