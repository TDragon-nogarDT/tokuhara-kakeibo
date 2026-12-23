// Reviewed source transformations for a guarded build only.
// Root updates retain ETag CAS and advance the server-enforced generation.
// No production activation, no Firebase configuration or credentials here.
import assert from 'node:assert/strict';
const change=(src,a,b)=>{
 assert.equal(src.split(a).length,2,'Review epoch root anchor: '+a.slice(0,90));
 return src.replace(a,()=>b);
};
export function integrateEpochRoots(monthly,backup,{modulePath='./write-epoch-prototype.mjs'}={}){
 const imports='import {prepareEpochWrite,requireWriteEpoch,householdData} from '+JSON.stringify(modulePath)+';\n';
 monthly=imports+change(monthly,'const {_diagnostic_ping_v1:ignored,...household}=data;','requireWriteEpoch(data);const household=householdData(data);');
 monthly=change(monthly,'checked(d,uid);d.beforePut();checked(d,uid);','const target=prepareEpochWrite(data,plan.target);\n checked(d,uid);d.beforePut();checked(d,uid);');
 monthly=change(monthly,'body:JSON.stringify(plan.target)','body:JSON.stringify(target)');
 monthly=change(monthly,'d.deepEqual(check.data,plan.target)','d.deepEqual(check.data,target)');
 backup=imports+change(backup,'const {_diagnostic_ping_v1: ignoredProbe, ...household}=data;','const household=householdData(data);');
 backup=change(backup,'return {etag,data};}','requireWriteEpoch(data);return {etag,data};}');
 backup=change(backup,'const {current,target,readRoot,url,appCheck,sessionUid}=await tkPrepareRestoreBackup(backup);','const {current,target:planned,readRoot,url,appCheck,sessionUid}=await tkPrepareRestoreBackup(backup);');
 backup=change(backup,'if(tkRestoreDeepEqual(target,current.data))return;','if(tkRestoreDeepEqual(planned,current.data))return;\n const target=prepareEpochWrite(current.data,planned);');
 backup=change(backup,'...current.data}));','...householdData(current.data)}));');
 // The previous snapshot is written to local storage. Re-check session
 // after that operation, immediately before the network write.
 backup=change(backup,'let result;try{result=await request','tkRequireReadSession(startUid);\n let result;try{result=await request');
 return {monthly,backup};
}
export function integrateEpochNativeBackup(source){
 return change(source,'const {_diagnostic_ping_v1:ignored,...household}=data;','const {_diagnostic_ping_v1:ignored,_write_epoch_v1:ignoredEpoch,...household}=data;');
}
