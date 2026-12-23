import {annualKey,parseAnnual,validateAnnual,people} from './annual-core.mjs';
export function createAnnualStore({requireSession,readState,saveExpected,readMonth,buildReport}){
 const requireUid=uid=>{if(!uid||requireSession(uid)!==uid)throw Error('ログイン状態が変わりました');};
 const read=async(year,person,uid)=>{
  requireUid(uid);const {raw,sessionUid}=await readState(annualKey(year,person));requireUid(uid);
  if(sessionUid!==uid)throw Error('認証不一致');
  return {raw,record:parseAnnual(raw,year,person)};
 };
 return {
  async load(year,uid,currentMonth){
   requireUid(uid);
   const annual=Promise.all(people.map(p=>read(year,p,uid).then(value=>({value}),()=>({error:true}))));
   const payroll=(async()=>{
    const months=Array.from({length:13},(_,i)=>i===12?String(year+1)+'-01':year+'-'+String(i+1).padStart(2,'0'));
    const records=await Promise.all(months.flatMap(m=>people.map(async p=>{
     requireUid(uid);const data=await readMonth('personal_'+m+'_'+p);requireUid(uid);if(!data)return null;
     if(data.offline)throw Error('offline');const v=JSON.parse(data.value);if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid payroll');return v;
    })));
    return buildReport({year,currentMonth,records});
   })().then(value=>({value}),()=>({error:true}));
   const [annualResults,payrollResult]=await Promise.all([annual,payroll]);requireUid(uid);
   return {annual:Object.fromEntries(people.map((p,i)=>[p,annualResults[i]])),payroll:payrollResult};
  },
  async save(year,person,uid,expectedRaw,next){
   requireUid(uid);const before=parseAnnual(expectedRaw,year,person);
   validateAnnual(next,year,person);if(next.revision!==before.revision+1)throw Error('revision');
   const raw=JSON.stringify(next);
   // Existing authenticated CAS checks expected raw, server ETag and readback.
   const result=await saveExpected(annualKey(year,person),expectedRaw,raw,uid);requireUid(uid);
   if(result?.fbOk!==true||result.value!==raw)throw Error('unverified');
   return {raw,record:next};
  }
 };
}
