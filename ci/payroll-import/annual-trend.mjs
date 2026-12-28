// Annual series are never filled by different sources; missing is not zero.
import {people,annualPayment,summarizePayroll,reconciliationStatus} from './annual-core.mjs';
export function trendYears(year){
 if(!Number.isInteger(year)||year<1900||year>9998)throw Error('year');
 return Array.from({length:Math.min(5,year-1899)},(_,i)=>year-i);
}
function subtotal(values){const known=values.filter(v=>v!==null);return known.length?known.reduce((a,b)=>a+b,0):null;}
export async function trendRow(year,person,loaded,currentMonth){
 if(person!=='all'&&!people.includes(person))throw Error('person');
 const scope=person==='all'?people:[person];
 const annuals=scope.map(p=>loaded?.annual?.[p]?.value?.record??null);
 const pay=scope.map(p=>{const r=loaded?.payroll?.value?.people?.find(x=>x.person===p);return r?summarizePayroll(r.rows):null;});
 const a=annuals.map(r=>r?annualPayment(r):null);
 const allPaidMonths=year+'-12'<=currentMonth;
 const annualConfirmed=allPaidMonths&&a.every(v=>v?.confirmed&&v.payment!==null);
 const checks=await Promise.all(annuals.map((r,i)=>r&&pay[i]?reconciliationStatus(pay[i],r).catch(()=>({status:'stale'})):null));
 const payrollConfirmed=allPaidMonths&&checks.every(c=>c?.status==='checked');
 const hasAnnualUnavailable=scope.some(p=>loaded?.annual?.[p]?.error||!loaded?.annual?.[p]?.value);
 return {year,
  payment:annualConfirmed?subtotal(a.map(v=>v.payment)):null,
  paymentStatus:hasAnnualUnavailable?'取得失敗':annualConfirmed?'対象範囲確認済み':allPaidMonths?'未登録・対象範囲未確認':'年途中・未確定',
  gross:subtotal(pay.map(v=>v?.gross??null)),net:subtotal(pay.map(v=>v?.net??null)),
  grossConfirmed:payrollConfirmed&&pay.every(v=>v?.gross!==null&&v?.gross!==undefined),
  netConfirmed:payrollConfirmed&&pay.every(v=>v?.net!==null&&v?.net!==undefined),
  payrollStatus:loaded?.payroll?.error||!loaded?.payroll?.value?'取得失敗':payrollConfirmed?'入力範囲確認済み':'入力済み分・範囲未確認',
  failed:hasAnnualUnavailable||!!loaded?.payroll?.error||!loaded?.payroll?.value};
}
export function trendDifference(current,prior,metric){
 if(!current||!prior||current.year!==prior.year+1||!['payment','gross','net'].includes(metric))return null;
 const complete=metric==='payment'?(r=>r.payment!==null):(r=>r[metric+'Confirmed']===true);
 const a=current[metric],b=prior[metric];
 if(!complete(current)||!complete(prior)||!Number.isFinite(a)||!Number.isFinite(b)||b<=0)return null;
 return {difference:a-b,rate:(a-b)/b*100};
}
const money=v=>v==null?'—':v.toLocaleString('ja-JP')+'円';
const sources={payment:'給与収入（源泉徴収票）',gross:'額面（給与・賞与明細）',net:'手取り（給与・賞与明細）'};
export function createAnnualTrendPanel(React,{jsx,jsxs},store){
 return function AnnualTrend({year,person,uid,currentMonth,sessionCurrent,selected,theme:h}){
  const [open,setOpen]=React.useState(false),[metric,setMetric]=React.useState('payment'),[retry,setRetry]=React.useState(0);
  const [cache,setCache]=React.useState({}),[rowState,setRowState]=React.useState({person:null,values:{}});
  const rows=rowState.person===person?rowState.values:{};
  const cacheRef=React.useRef({}),life=React.useRef(true);
  React.useLayoutEffect(()=>{life.current=true;return()=>{life.current=false;};},[]);
  const valid=()=>life.current&&!!uid&&sessionCurrent(uid);
  React.useEffect(()=>{
   if(!open||!valid())return;
   let active=true;
   const live=()=>active&&valid();
   (async()=>{
    // One year at a time; the store also bounds parallel monthly reads.
    for(const y of trendYears(year).slice(1)){
     if(!live())return;
     const prior=cacheRef.current[y];
     if(prior?.status==='ready')continue;
     const loading={status:'loading'};cacheRef.current[y]=loading;setCache({...cacheRef.current});
     try{
      const data=await store.load(y,uid,currentMonth,live);
      if(!live())return;
      const failed=people.some(p=>data.annual[p].error)||data.payroll.error;
      cacheRef.current[y]={status:failed?'partial':'ready',data};
     }catch{if(live())cacheRef.current[y]={status:'failed'};}
     if(live())setCache({...cacheRef.current});
    }
   })();
   return()=>{active=false;};
  },[open,year,uid,currentMonth,retry]);
  // A new person uses the same in-memory records. A changed current result
  // recomputes the active year's row; no extra cloud read or persistent cache.
  React.useEffect(()=>{
   if(!open||!valid())return;
   let active=true;setRowState({person,values:{}});
   for(const y of trendYears(year)){
    const data=y===year?selected:cache[y]?.data;
    if(!data)continue;
    trendRow(y,person,data,currentMonth).then(r=>{if(active&&valid())setRowState(old=>({person,values:{...(old.person===person?old.values:{}),[y]:r}}));},()=>{if(active&&valid())setRowState(old=>({person,values:{...(old.person===person?old.values:{}),[y]:{failed:true,year:y}}}));});
   }
   return()=>{active=false;};
  },[open,year,person,uid,selected,cache,currentMonth]);
  const btn={border:'1px solid '+h.glassBorder,borderRadius:10,background:h.inputBg,color:h.t1,minHeight:44,padding:'8px 10px',fontSize:13,fontWeight:700};
  const years=trendYears(year),values=years.map(y=>rows[y]?.[metric]).filter(Number.isFinite);
  const max=Math.max(1,...values),chart=values.length>=2;
  const action=(label,fn,disabled=false)=>jsx('button',{type:'button',style:{...btn,opacity:disabled?.5:1},disabled,onClick:fn,children:label});
  return jsxs('section',{'aria-label':'年次推移',style:{border:'1px solid '+h.glassBorder,borderRadius:14,padding:12,display:'grid',gap:8,minWidth:0},children:[
   jsx('button',{type:'button','aria-expanded':open,onClick:()=>setOpen(v=>!v),style:{...btn,textAlign:'left'},children:open?'年次推移を閉じる':'年次推移を表示'}),
   open&&jsxs(React.Fragment,{children:[
    jsx('p',{style:{margin:0,color:h.t2,lineHeight:1.6},children:'選択年を含む直近'+years.length+'年。源泉徴収票と明細の金額は別々に表示します。未登録年は0円として扱いません。'}),
    jsx('div',{style:{display:'flex',gap:6,flexWrap:'wrap'},children:Object.entries(sources).map(([k,label])=>jsx('button',{type:'button','aria-pressed':metric===k,onClick:()=>setMetric(k),style:{...btn,...(metric===k?{background:'#6330bf',color:'white'}:{})},children:label},k))}),
    jsx('div',{style:{display:'grid',gap:10},children:years.map(y=>{
     const r=rows[y],state=y===year?(selected?'ready':'loading'):cache[y]?.status;
     const value=r?.[metric]??null,diff=trendDifference(r,rows[y-1],metric);
     const status=r?(metric==='payment'?r.paymentStatus:r.payrollStatus)??'取得失敗':state==='failed'?'取得失敗':state==='partial'?'計算中…':'取得中…';
     return jsxs('div',{style:{display:'grid',gap:4},children:[
      jsxs('div',{style:{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap'},children:[jsx('strong',{children:y+'年'}),jsx('strong',{children:money(value)})]}),
      chart&&value!==null&&jsx('div',{'aria-hidden':true,style:{height:8,background:h.glassBorder,borderRadius:8},children:jsx('div',{style:{width:(value/max*100)+'%',background:'#7953d3',height:8,borderRadius:8}})}),
      jsx('span',{style:{color:h.t2,fontSize:12},children:status}),
      diff&&jsx('span',{style:{fontSize:12,color:h.t2},children:'前年比 '+(diff.rate>=0?'+':'')+diff.rate.toFixed(1)+'%（'+(diff.difference>=0?'+':'')+money(diff.difference)+'）'}),
      y!==year&&(state==='partial'||state==='failed')&&action(y+'年を再読込',()=>{delete cacheRef.current[y];setRetry(v=>v+1);})
     ]},y);
    })})
   ]})
  ]});
 };
}
