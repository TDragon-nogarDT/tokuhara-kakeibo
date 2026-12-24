import {annualKey,parseAnnual,validateAnnual,people} from './annual-core.mjs';
import {monthlyDetailStatus} from './monthly-detail-ledger.mjs';
import {readAnnualLedger,planAnnualAppend} from './annual-revision-ledger.mjs';
export function createAnnualStore({requireSession,readState,saveExpected,readMonth,buildReport,readLedgerRoot=null,useMonthlyLedger=false}){
 const requireUid=uid=>{if(!uid||requireSession(uid)!==uid)throw Error('ログイン状態が変わりました');};
 const readRoot=async uid=>{
  requireUid(uid);const data=await readLedgerRoot();requireUid(uid);
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('年次履歴を取得できません');
  return data;
 };
 const readHead=async(data,year,person)=>{
  if(Object.hasOwn(data,annualKey(year,person)))throw Error('旧形式の年次記録を検出しました。移行が必要です');
  return readAnnualLedger(data,year,person);
 };
 const read=async(year,person,uid,root)=>{
  if(root){const head=await readHead(await root,year,person);requireUid(uid);return {raw:head.raw,record:head.record};}
  requireUid(uid);const {raw,sessionUid}=await readState(annualKey(year,person));requireUid(uid);
  if(sessionUid!==uid)throw Error('認証不一致');
  return {raw,record:parseAnnual(raw,year,person)};
 };
 return {
  async load(year,uid,currentMonth,isCurrent=()=>true){
   requireUid(uid);if(!isCurrent())throw Error("cancelled");
   const root=readLedgerRoot?readRoot(uid):null;
   const annual=Promise.all(people.map(p=>read(year,p,uid,root).then(value=>({value}),()=>({error:true}))));
   const payroll=(async()=>{
    const months=Array.from({length:13},(_,i)=>i===12?String(year+1)+'-01':year+'-'+String(i+1).padStart(2,'0'));
    const keys=months.flatMap(m=>people.map(p=>'personal_'+m+'_'+p)),records=[];
    for(let i=0;i<keys.length;i+=4){
     requireUid(uid);if(!isCurrent())throw Error('cancelled');
     records.push(...await Promise.all(keys.slice(i,i+4).map(async key=>{
      requireUid(uid);const data=root?((await root)[key]===undefined?null:{value:(await root)[key]}):await readMonth(key);requireUid(uid);if(!data)return null;
      if(data.offline)throw Error('offline');const v=JSON.parse(data.value);if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid payroll');return v;
     })));
    }
    const detailStates=useMonthlyLedger&&root?await Promise.all(months.flatMap(m=>people.map(async p=>{try{return (await monthlyDetailStatus(await root,m,p)).states;}catch{return {salary:'invalid',bonus:'invalid'};}}))):null;
    requireUid(uid);return buildReport({year,currentMonth,records,detailStates});
   })().then(value=>({value}),()=>({error:true}));
   const [annualResults,payrollResult]=await Promise.all([annual,payroll]);requireUid(uid);if(!isCurrent())throw Error("cancelled");
   return {annual:Object.fromEntries(people.map((p,i)=>[p,annualResults[i]])),payroll:payrollResult};
  },
  async save(year,person,uid,expectedRaw,next){
   requireUid(uid);
   if(readLedgerRoot){
    const head=await readHead(await readRoot(uid),year,person);requireUid(uid);
    if(head.raw!==expectedRaw)throw Error('別端末で年次履歴が変わりました。再読み込みしてください');
    const plan=planAnnualAppend(head,next,year,person);
    const result=await saveExpected(plan.key,plan.expectedRaw,plan.raw,uid);requireUid(uid);
    if(result?.fbOk!==true||result.value!==plan.raw)throw Error('履歴保存を確認できません。再読み込みしてください');
    const verified=await readHead(await readRoot(uid),year,person);requireUid(uid);
    if(verified.raw!==plan.raw)throw Error('年次履歴の読戻しが一致しません。再実行せず再読み込みしてください');
    return {raw:verified.raw,record:verified.record};
   }
   const before=parseAnnual(expectedRaw,year,person);
   validateAnnual(next,year,person);if(next.revision!==before.revision+1)throw Error('revision');
   const raw=JSON.stringify(next);
   // Existing authenticated CAS checks expected raw, server ETag and readback.
   const result=await saveExpected(annualKey(year,person),expectedRaw,raw,uid);requireUid(uid);
   if(result?.fbOk!==true||result.value!==raw)throw Error('unverified');
   return {raw,record:next};
  }
 };
}
