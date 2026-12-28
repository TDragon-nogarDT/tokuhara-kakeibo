// Root ETag CAS: one authenticated PUT, no automatic retry. All other keys are retained.
import {monthlyDetailStatus,planMonthlyDetailSave,validateAllMonthlyDetailLedgers} from './monthly-detail-ledger.mjs';
function requireUid(d,uid){if(!uid||d.requireSession(uid)!==uid)throw Error('ログイン状態が変わりました');}
function checked(d,uid){requireUid(d,uid);if(!d.allowed()||d.isOffline())throw Error('検証環境のオンライン接続が必要です');}
const key=(month,person)=>'personal_'+month+'_'+person;
async function openRoot(d,uid){
 checked(d,uid);
 const token=await d.getAuthTok(),appCheck=await d.getAppCheckTok();checked(d,uid);
 if(!token||!appCheck)throw Error('認証を確認できません');
 const url=d.rootUrl(token);
 const read=async()=>{
  checked(d,uid);
  const r=await d.request(url,{method:'GET',headers:{'X-Firebase-AppCheck':appCheck,'X-Firebase-ETag':'true'},cache:'no-store'});
  if(!r.ok||!r.headers.get('ETag'))throw Error('家計の最新版を取得できません');
  const data=await r.json();checked(d,uid);
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('家計形式が不正です');
  const {_diagnostic_ping_v1:ignored,...household}=data;
  d.validateRoot(household);await validateAllMonthlyDetailLedgers(household);checked(d,uid);
  return {data,etag:r.headers.get('ETag')};
 };
 return {url,appCheck,read};
}
export async function loadMonthlyDetailGuard({month,person,uid},d){
 const transport=await openRoot(d,uid),{data}=await transport.read();
 const {head,states}=await monthlyDetailStatus(data,month,person);checked(d,uid);
 return {expectedPersonal:data[key(month,person)]??null,expectedHead:head.head,states};
}
export async function saveMonthlyDetail({month,person,uid,expectedPersonal,expectedHead,next,reconfirmStale},d){
 const transport=await openRoot(d,uid),{data,etag}=await transport.read();
 const plan=await planMonthlyDetailSave(data,month,person,{expectedPersonal,expectedHead,next,reconfirmStale});
 // Keep the pre-existing personal recurring snapshot rule for an ordinary
 // income save, deriving it from the same live root. A stale-detail-only
 // cancellation must not edit an unrelated snapshot.
 if(!reconfirmStale&&d.recurringSnapshot){
  const record=JSON.parse(plan.personalRaw);
  record._recurringSnapshot=d.recurringSnapshot(data,month,person,record);
  plan.personalRaw=JSON.stringify(record);plan.target[plan.personalKey]=plan.personalRaw;
 }
 checked(d,uid);d.beforePut();checked(d,uid);
 let response;
 try{response=await d.request(transport.url,{method:'PUT',headers:{'X-Firebase-AppCheck':transport.appCheck,'Content-Type':'application/json','if-match':etag},body:JSON.stringify(plan.target),cache:'no-store'});}
 catch{throw Error('保存通信が中断されました。再送せず読込み直してください');}
 if(response.status===412)throw Error('別端末の更新が検出されました');
 if(!response.ok)throw Error('保存結果を確認できません');
 const check=await transport.read();checked(d,uid);
 if(!d.deepEqual(check.data,plan.target))throw Error('保存の読戻しが一致しません。再送せず読込み直してください');
 return {fbOk:true,value:plan.personalRaw};
}
