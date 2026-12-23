// Development-only protocol sketch: prevents unmodified legacy writers on an
// initialized root. It is NOT an authorization boundary against an allowed UID.
// Do not publish these rules or enable writes until emulator/integration tests.
export const WRITE_EPOCH='_write_epoch_v1';
const isRoot=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validEpoch=x=>Number.isSafeInteger(x)&&x>=0&&x<Number.MAX_SAFE_INTEGER;
export function prepareEpochWrite(current,target){
 if(!isRoot(current)||!isRoot(target)||!validEpoch(current[WRITE_EPOCH]))throw Error('書込世代が未初期化または不正です。更新を中止します');
 if(Object.prototype.hasOwnProperty.call(target,WRITE_EPOCH)&&target[WRITE_EPOCH]!==current[WRITE_EPOCH])throw Error('バックアップ・入力から書込世代を変更できません');
 if(typeof target['tokuhara-master-v2']!=='string')throw Error('マスターがありません');
 return {...target,[WRITE_EPOCH]:current[WRITE_EPOCH]+1};
}
// A fragment only, not deployable rules: caller must preserve all pre-existing
// authentication predicates and other rules. An admin must initialize epoch 0
// while writes are blocked, after backup. Never derive UID from client input.
export function epochRulePredicate(){
 const k=WRITE_EPOCH;
 return `data.child('${k}').isNumber() && newData.child('${k}').isNumber() && data.child('${k}').val() >= 0 && data.child('${k}').val() < 9007199254740991 && newData.child('${k}').val() === data.child('${k}').val() + 1 && newData.child('tokuhara-master-v2').isString()`;
}
// A synthetic model of the planned condition, not the Firebase rules evaluator.
export function modelEpochRule({authorized,current,target}){
 return authorized===true&&isRoot(current)&&isRoot(target)&&validEpoch(current[WRITE_EPOCH])&&target[WRITE_EPOCH]===current[WRITE_EPOCH]+1&&typeof target['tokuhara-master-v2']==='string';
}

// Keep operational synchronization state separate from exported household data.
export function requireWriteEpoch(root){
 if(!isRoot(root)||!validEpoch(root[WRITE_EPOCH]))throw Error('書込世代が未初期化または不正です。更新を中止します');
 return root[WRITE_EPOCH];
}
export function householdData(root){
 if(!isRoot(root))throw Error('家計データ形式が不正です');
 const {[WRITE_EPOCH]:epoch,_diagnostic_ping_v1:probe,...data}=root;
 return data;
}
