// Reviewed source transformations for a guarded build only.
// Root updates retain ETag CAS or use an atomic generation-gated anchor PATCH.
import assert from 'node:assert/strict';
const change=(src,a,b)=>{
 assert.equal(src.split(a).length,2,'Review epoch root anchor: '+a.slice(0,90));
 return src.replace(a,()=>b);
};
export function integrateEpochRoots(monthly,backup,{modulePath='./write-epoch-prototype.mjs',anchorPath='./history-anchors.mjs'}={}){
 const imports='import {requireWriteEpoch,householdData} from '+JSON.stringify(modulePath)+';\nimport {verifyHistoryRoot,planAnchoredRoot,putAnchoredRoot} from '+JSON.stringify(anchorPath)+';\n';
 monthly=imports+change(monthly,'const {_diagnostic_ping_v1:ignored,...household}=data;','requireWriteEpoch(data);await verifyHistoryRoot(url,data,{request:d.request,appCheck,checkSession:()=>checked(d,uid)});const household=householdData(data);');
 monthly=change(monthly,'checked(d,uid);d.beforePut();checked(d,uid);','const guarded=await planAnchoredRoot(data,plan.target);\n checked(d,uid);d.beforePut();checked(d,uid);');
 monthly=change(monthly,"d.request(transport.url,{method:'PUT',headers:{'X-Firebase-AppCheck':transport.appCheck,'Content-Type':'application/json','if-match':etag},body:JSON.stringify(plan.target),cache:'no-store'})","putAnchoredRoot(transport.url,data,guarded,{request:d.request,appCheck:transport.appCheck,etag,checkSession:()=>checked(d,uid)})");
 monthly=change(monthly,'d.deepEqual(check.data,plan.target)','d.deepEqual(check.data,guarded.target)');
 backup=imports+change(backup,'const {_diagnostic_ping_v1: ignoredProbe, ...household}=data;','await verifyHistoryRoot(url,data,{request,appCheck,checkSession:()=>tkRequireReadSession(sessionUid)});const household=householdData(data);');
 backup=change(backup,'return {etag,data};}','requireWriteEpoch(data);await verifyHistoryRoot(url,data,{request,appCheck,checkSession:()=>tkRequireReadSession(sessionUid)});return {etag,data};}');
 backup=change(backup,'const {current,target,readRoot,url,appCheck,sessionUid}=await tkPrepareRestoreBackup(backup);','const {current,target:planned,readRoot,url,appCheck,sessionUid}=await tkPrepareRestoreBackup(backup);');
 backup=change(backup,'if(tkRestoreDeepEqual(target,current.data))return;','if(tkRestoreDeepEqual(planned,current.data))return;\n const guarded=await planAnchoredRoot(current.data,planned),target=guarded.target;');
 backup=change(backup,'...current.data}));','...householdData(current.data)}));');
 backup=change(backup,'request(url,{method:"PUT",headers,body:JSON.stringify(target),cache:"no-store"})','putAnchoredRoot(url,current.data,guarded,{request,appCheck,etag:current.etag,checkSession:()=>tkRequireReadSession(startUid)})');
 return {monthly,backup};
}
export function integrateEpochNativeBackup(source){
 // Native export is an offline privileged dump, not a second cloud request.
 // Verify the co-captured index before excluding it and the write generation.
 source=change(source,"const data=parse(decoded)?.households?.tokuhara_family_v1?.data;",
 `const family=parse(decoded)?.households?.tokuhara_family_v1;
 const data=family?.data;
 const isHistoryKey=k=>/^tokuhara-payroll-(annual|detail)-ledger-/.test(k);
 const epoch=data?._write_epoch_v1,index=family?.payroll_history_anchor_v1??{};
 if(epoch!==undefined||Object.keys(data??{}).some(isHistoryKey)||family?.payroll_history_anchor_v1!==undefined){
  require(Number.isSafeInteger(epoch)&&epoch>=0&&object(index),'INVALID_HISTORY_INDEX');
  const keys=Object.keys(data).filter(isHistoryKey).sort();
  require(JSON.stringify(keys)===JSON.stringify(Object.keys(index).sort()),'HISTORY_INDEX_MISMATCH');
  for(const key of keys){const item=index[key];require(object(item)&&Object.keys(item).length===2&&Number.isSafeInteger(item.generation)&&item.generation>=1&&item.generation<=epoch&&typeof data[key]==='string'&&item.digest===hash(data[key]),'HISTORY_DIGEST_MISMATCH');}
 }`);
 return change(source,'const {_diagnostic_ping_v1:ignored,...household}=data;','const {_diagnostic_ping_v1:ignored,_write_epoch_v1:ignoredEpoch,...household}=data;');
}
