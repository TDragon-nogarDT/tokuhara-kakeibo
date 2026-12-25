import {summarizeDetails,detailLabels,detailKeys} from "./payroll-details.mjs";
import {payrollFormStyles,pdfPrivacy,pdfReadMessage,registerPayrollDraftGuard} from "./payroll-form-ui.mjs";
import {createAnnualTrendPanel} from "./annual-trend.mjs";
import {createIsolatedReader} from './isolated-client.mjs';
import {people,amounts,formSlip,updateAnnual,summarizePayroll,compareAnnual,householdAnnual,annualPayment,makeReconciliation,reconciliationStatus,blankReconciliation} from './annual-core.mjs';
const labels={
 payment:'支払金額',employmentIncome:'給与所得控除後の金額（調整控除後）',incomeDeductions:'所得控除の額の合計額',withholdingTax:'源泉徴収税額',socialInsuranceTotal:'社会保険料等の金額',socialInsuranceInner:'社会保険料等の内書',basicDeduction:'基礎控除の額',spouseDeduction:'配偶者（特別）控除の額',lifeInsuranceDeduction:'生命保険料の控除額',earthquakeInsuranceDeduction:'地震保険料の控除額',housingLoanTaxCredit:'住宅借入金等特別控除の額'
};
const names={tocchan:'とっくん',sae:'さえさん'};
const yen=v=>v==null?'—':v.toLocaleString('ja-JP')+'円';
const coverageText=r=>!r?'取得できません':r.noEmploymentIncomeConfirmed?'給与なし・確認済み':r.coverage==='all'?'対象範囲確認済み':r.slips.length?'対象範囲未確認':'未登録';
const init=(s,n)=>({payerLabel:s?.payerLabel??(n===0?'現勤務先':''),adjustmentStatus:s?.adjustmentStatus??'unknown',overlap:s?.overlap??(n===0?'independent':'unknown'),includedBy:s?.includedBy??'',...Object.fromEntries(amounts.map(k=>[k,s?.[k]==null?'':String(s[k])]))});
const normMoney=s=>{const n=s.normalize('NFKC').trim();return /^\d{1,3}(,\d{3})+$/.test(n)?n.replaceAll(',',''):n;};
export function createAnnualTaxPanel(React,{jsx,jsxs},store,readerFactory=createIsolatedReader){
 const AnnualTrend=createAnnualTrendPanel(React,{jsx,jsxs},store);
 return function AnnualTaxPanel({month,theme:h,currentMonth,uid,sessionCurrent,legacyPanel}){
  const maxYear=Number(currentMonth.slice(0,4));
  const [year,setYear]=React.useState(()=>Math.min(maxYear,Math.max(1900,Number(month.slice(0,4)))));
  const [person,setPerson]=React.useState('all'),[loaded,setLoaded]=React.useState(null),[loading,setLoading]=React.useState(true),[refresh,setRefresh]=React.useState(0);
  const [draft,setDraft]=React.useState(null),[pending,setPending]=React.useState(null),[pdfConfirmed,setPdfConfirmed]=React.useState(false),[confirmed,setConfirmed]=React.useState(false);
  const [notice,setNotice]=React.useState(''),[saving,setSaving]=React.useState(false),[uncertain,setUncertain]=React.useState(false);
  const [coverConfirm,setCoverConfirm]=React.useState(false),[removing,setRemoving]=React.useState(null);
  const [recon,setRecon]=React.useState(null),[reconState,setReconState]=React.useState(null),[reconConfirmed,setReconConfirmed]=React.useState(false);
  const [pdfNotice,setPdfNotice]=React.useState('');
  const life=React.useRef(false),seq=React.useRef(0),reader=React.useRef(null),fileInput=React.useRef(null),busy=React.useRef(false);
  const current=()=>life.current&&uid&&sessionCurrent(uid);
  const cancelRead=()=>{seq.current++;reader.current?.cancel();reader.current=null;};
  const clearReview=()=>{setPdfNotice('');cancelRead();setPending(null);setPdfConfirmed(false);};
  const clearEditor=()=>{clearReview();setDraft(null);setConfirmed(false);setRemoving(null);setCoverConfirm(false);setRecon(null);setReconConfirmed(false);};
  React.useLayoutEffect(()=>{life.current=true;return()=>{life.current=false;cancelRead();};},[]);
  React.useEffect(()=>{
   let active=true;setLoading(true);setLoaded(null);setUncertain(false);setNotice('');
   if(!current()){setLoading(false);setNotice('ログイン・オンライン接続を確認してください。');return;}
   store.load(year,uid,currentMonth,()=>active&&current()).then(v=>{if(active&&current())setLoaded(v);},()=>{if(active&&current())setNotice('年次情報の取得に失敗しました。更新してください。');}).finally(()=>{if(active&&current())setLoading(false);});
   return()=>{active=false;};
  },[year,uid,currentMonth,refresh]);
  React.useEffect(()=>{
   if(!draft&&!recon)return;
   const listener=e=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',listener);return()=>window.removeEventListener('beforeunload',listener);
  },[!!draft,!!recon]);
  React.useLayoutEffect(()=>registerPayrollDraftGuard(()=>!busy.current&&(!(draft||recon)||window.confirm("未保存の入力を破棄しますか？"))),[!!draft,!!recon]);
  const locked=saving||loading||uncertain;
  const slot=person==='all'?null:loaded?.annual?.[person]?.value;
  const record=slot?.record;
  const payroll=p=>{const data=loaded?.payroll?.value?.people?.find(x=>x.person===p);return data?summarizePayroll(data.rows):null;};
  const switchTo=(fn)=>{if(busy.current)return;if((draft||recon)&&!window.confirm('未保存の入力を破棄しますか？'))return;clearEditor();setNotice('');fn();};
  const open=s=>{if(locked||!record||!current())return;clearReview();setNotice('');setConfirmed(false);setDraft({id:s?.id??crypto.randomUUID(),values:init(s,record.slips.length),existing:s??null});};
  const edit=(k,v)=>{clearReview();setConfirmed(false);setDraft(d=>({...d,values:{...d.values,[k]:v}}));};
  const read=async e=>{
   const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(!readerFactory||!file||!draft||locked||!current())return;
   clearReview();setConfirmed(false);setNotice('');setPending({status:'reading'});const id=seq.current;
   try{
    reader.current=readerFactory();const result=await reader.current.read(file,'withholding');if(id!==seq.current||!current())return;
    if(result.status!=='review'||!amounts.some(k=>result.fields?.[k]?.state==='candidate')){setPending(null);setPdfNotice(pdfReadMessage(result.status==='review'?'no-amount':result.reason,result.diagnostic));return;}
    setPending({status:'review',year:result.year?.state==='candidate'?result.year.value:null,fields:result.fields});
   }catch{if(id===seq.current&&current()){setPending(null);setPdfNotice(pdfReadMessage('pdf-unreadable'));}}
  };
  const apply=()=>{
   if(!draft||!current()||locked||!pdfConfirmed||pending?.status!=='review'||(pending.year!==null&&pending.year!==year))return;
   const proposal=Object.fromEntries(amounts.filter(k=>pending.fields?.[k]?.state==='candidate').map(k=>[k,String(pending.fields[k].value)]));
   // No guessed fields; absent or ambiguous fields leave the draft unchanged.
   setDraft(d=>({...d,values:{...d.values,...proposal}}));clearReview();setConfirmed(false);setPdfNotice('候補を入力欄に反映しました。原本と照合してから保存してください。');
  };
  let nextSlip=null,validation='';
  if(draft&&record)try{
   const now=new Date().toISOString(),slip=formSlip(Object.fromEntries(Object.entries(draft.values).map(([k,v])=>[k,amounts.includes(k)?normMoney(v):v])),{id:draft.id,now});
   updateAnnual(record,{type:'upsert',slip},now);nextSlip=slip;
  }catch(e){validation=e.message;}
  const save=async change=>{
   if(!current()||locked||busy.current||!slot)return;
   let next;try{next=updateAnnual(record,change,new Date().toISOString());}catch(e){setNotice(e.message);return;}
   busy.current=true;setSaving(true);setNotice('');
   try{
    const value=await store.save(year,person,uid,slot.raw,next);
    if(!current())return;
    setLoaded(old=>({...old,annual:{...old.annual,[person]:{value}}}));clearEditor();setNotice('登録内容を保存しました。');
   }catch{if(current()){setUncertain(true);setNotice('保存結果を確認できませんでした。再送せず「更新」で登録内容を確認してください。');}}
   finally{busy.current=false;if(current())setSaving(false);}
  };
  const {button:btn,primary:primaryBtn,control:input,section:box}=payrollFormStyles(h,h.accent);
  const action=(title,fn,disabled=false,primary=false)=>jsx('button',{type:'button',disabled,onClick:fn,style:{...(primary?primaryBtn:btn),opacity:disabled?.55:1},children:title});
  const line=(label,value)=>jsxs('div',{style:{display:'flex',alignItems:'baseline',justifyContent:'space-between',gap:8,flexWrap:'wrap'},children:[jsx('span',{style:{color:h.t2},children:label}),jsx('strong',{style:{textAlign:'right',overflowWrap:'anywhere'},children:value})]});
  const paragraph=s=>jsx('p',{style:{margin:0,lineHeight:1.6,color:h.t2},children:s});
  const section=(title,children)=>jsxs('section',{'aria-label':title,style:box,children:[jsx('strong',{style:{fontSize:16},children:title}),...children]});
  const check=(label,value,onChange,disabled)=>jsxs('label',{style:{display:'flex',gap:8,alignItems:'flex-start',lineHeight:1.6},children:[jsx('input',{type:'checkbox',checked:value,disabled,onChange:e=>onChange(e.target.checked)}),label]});
  const select=(key,title,options)=>jsxs('label',{style:{display:'grid',gap:4},children:[title,jsx('select',{style:input,value:draft.values[key],disabled:locked,onChange:e=>edit(key,e.target.value),children:options.map(([v,l])=>jsx('option',{value:v,children:l},v))})]});
  const field=k=>jsxs('label',{style:{display:'grid',gap:4,minWidth:0},children:[labels[k]+(k==='payment'?'（必須）':''),jsx('input',{style:input,type:'text',inputMode:'numeric','aria-label':labels[k],value:draft.values[k],placeholder:'未入力',disabled:locked,onChange:e=>edit(k,e.target.value)})]},k);
  const card=p=>{
   const r=loaded?.annual?.[p]?.value?.record, pay=payroll(p), annual=r?compareAnnual(pay,r):null;
   return section(names[p],[
    line('源泉徴収票',annual?.payment==null?'—':yen(annual.payment)),paragraph(coverageText(r)),
    line('手取り（入力済み分）',yen(pay?.net)),action(names[p]+'の詳細',()=>switchTo(()=>setPerson(p)),locked&&!uncertain)
   ]);
  };
  const pay=person==='all'?null:payroll(person),comp=record?compareAnnual(pay,record):null;
  React.useEffect(()=>{
   let active=true;setReconState(null);
   if(record&&pay)reconciliationStatus(pay,record).then(v=>{if(active&&current())setReconState(v);},()=>{if(active&&current())setReconState({status:'stale',residual:null});});
   return()=>{active=false;};
  },[loaded,person,year]);
  const saveReconciliation=async()=>{
   if(!recon||!reconConfirmed||!record||!current()||locked||busy.current)return;
   const val=k=>{const s=normMoney(recon[k]);return /^\d{1,10}$/.test(s)?Number(s):NaN;};
   const identity={record,year,person,uid};
   busy.current=true;setSaving(true);
   let data;
   try{data=await makeReconciliation(pay,record,{excludedFromTaxable:val('excludedFromTaxable'),notInPayrollGross:val('notInPayrollGross')},new Date().toISOString());}
   catch(e){if(current())setNotice(e.message);}
   finally{busy.current=false;if(current())setSaving(false);}
   if(data&&current()&&identity.record===record&&identity.year===year&&identity.person===person&&identity.uid===uid)await save({type:'reconcile',reconciliation:data});
  };
  const house=householdAnnual(people.map(p=>loaded?.annual?.[p]?.value?.record));
  const details=summarizeDetails((loaded?.payroll?.value?.people??[]).filter(p=>person==='all'||p.person===person).flatMap(p=>p.rows));
  const nets=people.map(p=>payroll(p)?.net).filter(v=>v!=null);
  return jsxs('section',{'aria-label':'年収・税金',style:{display:'grid',gap:12,color:h.t1,fontSize:14,overflowWrap:'anywhere'},children:[
   jsx('h2',{style:{margin:0,fontSize:20},children:'年収・税金'}),
   jsxs('div',{style:{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'},children:[action('前年',()=>switchTo(()=>setYear(y=>y-1)),year<=1900||saving),jsx('strong',{children:year+'年分'}),action('翌年',()=>switchTo(()=>setYear(y=>y+1)),year>=maxYear||saving), action('更新',()=>switchTo(()=>setRefresh(v=>v+1)),saving)]}),
   jsx('div',{style:{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:6},children:[['all','世帯'],...people.map(p=>[p,names[p]])].map(([p,n])=>jsx('div',{children:action(n,()=>switchTo(()=>setPerson(p)),saving,person===p)},p))}),
   loading&&jsx('p',{role:'status',children:'年次情報を読み込み中…'}),
   notice&&jsx('p',{role:'status',style:{margin:0,color:h.t2},children:notice}),
   !loading&&loaded&&jsxs(React.Fragment,{children:[
    loaded.payroll.error&&paragraph('給与・賞与明細の取得に失敗しました。月次集計は表示できません。'),
    person==='all'?jsxs(React.Fragment,{children:[
     section('年間サマリー',[line('給与収入（源泉徴収票）',house.confirmed?yen(house.payment):'未確定'),!house.confirmed&&line('票の登録済み分',yen(house.payment)),line('手取り（明細入力済み分）',yen(nets.length?nets.reduce((a,b)=>a+b,0):null))]),
     ...people.map(card)
    ]}):!record?paragraph('源泉徴収票の取得に失敗しました。更新してください。'):jsxs(React.Fragment,{children:[
     section('年間サマリー',[line('給与収入（源泉徴収票）',comp.confirmed?yen(comp.payment):'未確定'),!comp.confirmed&&line('票の登録済み分',yen(comp.payment)),paragraph(coverageText(record)),line('手取り（明細入力済み分）',yen(pay?.net))]),
     section('源泉徴収票',[
      ...record.slips.map(s=>jsxs('div',{style:{borderBottom:'1px solid '+h.glassBorder,paddingBottom:9,display:'grid',gap:6},children:[
       line(s.payerLabel,yen(s.payment)),paragraph(s.overlap==='independent'?'独立した票':s.overlap==='included'?'別の票に含まれる（合計対象外）':'重複未確認（合計対象外）'),
       jsxs('div',{style:{display:'flex',gap:8,flexWrap:'wrap'},children:[action('編集：'+s.payerLabel,()=>open(s),locked||!!draft||!!recon),action('登録を取り消す：'+s.payerLabel,()=>{setRemoving(s.id);setNotice('');},locked||!!draft||!!recon)]}),
       removing===s.id&&jsxs('div',{role:'alert',children:[paragraph(year+'年分・'+names[person]+'・'+s.payerLabel+'の登録を取り消します。月次給与は変更しません。履歴方式では取消前の記録がバックアップ・履歴に残ります。'),action('取り消しを確定',()=>save({type:'remove',id:s.id}),locked,true),action('戻る',()=>setRemoving(null),saving)]})
      ]},s.id)),
      action(record.slips.length?'源泉徴収票を追加':'源泉徴収票を登録',()=>open(null),locked||!!draft||!!recon||record.slips.length>=20,true),
      record.slips.length>0&&check('この年の全給与が登録済みの票に含まれ、重複関係を確認しました。',coverConfirm,setCoverConfirm,locked||!!draft||!!recon||record.slips.some(s=>s.overlap==='unknown')),
      record.slips.length>0&&action('対象範囲を確認済みにする',()=>save({type:'coverage',coverage:'all'}),locked||!!draft||!!recon||!coverConfirm||record.slips.some(s=>s.overlap==='unknown')),
      record.coverage==='all'&&action('対象範囲の確認を取り消す',()=>save({type:'coverage',coverage:'unknown'}),locked||!!draft||!!recon),
      record.slips.length===0&&!record.noEmploymentIncomeConfirmed&&check('この年に給与・賞与収入がないことを確認しました。',coverConfirm,setCoverConfirm,locked||!!draft||!!recon),
      record.slips.length===0&&!record.noEmploymentIncomeConfirmed&&action('給与なしとして登録',()=>save({type:'coverage',coverage:'all',noEmploymentIncomeConfirmed:true}),locked||!!draft||!!recon||!coverConfirm)
     ]),
     draft&&section('源泉徴収票の入力',[
      jsx('strong',{children:year+'年分｜'+names[person]}),
      paragraph((readerFactory?pdfPrivacy+' ':'源泉徴収票を見ながら金額を入力してください。')+'氏名・住所等は登録しません。空欄と0円は区別します。'),
      readerFactory&&action('源泉徴収票PDFから読み取る',()=>fileInput.current?.click(),locked,true),
      readerFactory&&jsx('input',{ref:fileInput,type:'file',accept:'application/pdf,.pdf','aria-label':'源泉徴収票PDFファイル',style:{display:'none'},disabled:locked,onChange:read}),
      pdfNotice&&jsx('p',{role:'status',style:{margin:0,color:h.t2,lineHeight:1.5},children:pdfNotice}),
      pending?.status==='reading'&&jsxs('div',{role:'status',children:['読み取り中…',action('読み取りを取消',clearReview)]}),
      pending?.status==='review'&&section('PDF読み取り候補',[
       paragraph(pending.year===null?'対象年は読み取れませんでした。原本で確認してください。':'読取対象年：'+pending.year+'年分'),
       pending.year!==null&&pending.year!==year&&jsx('p',{role:'alert',children:'対象年が一致しません。候補は反映できません。'}),
       ...amounts.filter(k=>pending.fields?.[k]?.state==='candidate').map(k=>line(labels[k]+'（入力欄 '+yen(draft.values[k]===''?null:Number(normMoney(draft.values[k])))+'）',yen(pending.fields[k].value))),
       check('原本の人物・対象年・金額を確認しました。',pdfConfirmed,setPdfConfirmed,locked||(pending.year!==null&&pending.year!==year)),
       action('候補を入力欄に反映',apply,locked||!pdfConfirmed||(pending.year!==null&&pending.year!==year),true),action('候補を破棄',clearReview)
      ]),
      jsx('label',{style:{display:'grid',gap:4},children:jsxs(React.Fragment,{children:['票の識別名（正式社名不要）',jsx('input',{style:input,value:draft.values.payerLabel,maxLength:30,disabled:locked,onChange:e=>edit('payerLabel',e.target.value)})]})}),
      ...amounts.slice(0,6).map(field),
      jsx('details',{children:jsxs(React.Fragment,{children:[jsx('summary',{children:'その他の控除を入力'}),...amounts.slice(6).map(field)]})}),
      select('adjustmentStatus','年末調整状況',[['unknown','不明'],['adjusted','済'],['unadjusted','未済']]),
      select('overlap','他の票との関係',[['independent','独立した票'],['included','別の票に含まれる'],['unknown','不明']]),
      draft.values.overlap==='included'&&select('includedBy','含まれる先の票',[['','選択してください'],...record.slips.filter(s=>s.id!==draft.id&&s.overlap==='independent').map(s=>[s.id,s.payerLabel])]),
      draft.existing&&paragraph('訂正前の支払金額：'+yen(draft.existing.payment)),
      check('この年・人物の原本の金額を確認しました。',confirmed,setConfirmed,locked||!!pending),
      validation&&jsx('p',{role:'alert',style:{margin:0,color:h.warning},children:validation}),
      action('保存',()=>save({type:'upsert',slip:nextSlip}),locked||!!pending||!nextSlip||!confirmed,true),
      action('取消',()=>switchTo(()=>{}),saving)
     ]),
     section('給与収入の照合',[line('額面合計（明細入力済み分）',yen(pay?.gross)),line('支払金額（票の登録済み分）',yen(comp.payment)),line('暫定差額（明細－票）',yen(comp.difference)),paragraph('票と明細は対象範囲・金額の定義が異なる場合があります。一致しても完全性の証明ではありません。'),pay&&paragraph('給与の額面入力：'+pay.salaryGrossMonths+'/'+pay.eligibleSalaryMonths+'支給月。額面・手取りの組合せが未確認：'+pay.missing+'件。'),
      record.reconciliation.payrollCoverageConfirmed&&paragraph(reconState?.status==='checked'?'任意照合済（入力内容に基づく確認）':reconState?.status==='stale'?'明細または対象範囲が更新されたため再確認が必要です。':'照合状態を確認中…'),
      reconState?.status==='checked'&&line('照合残差',yen(reconState.residual)),
      action('差額の詳細を照合',()=>{setRecon({excludedFromTaxable:record.reconciliation.excludedFromTaxable?.toString()??'',notInPayrollGross:record.reconciliation.notInPayrollGross?.toString()??''});setReconConfirmed(false);},locked||!!draft||!!recon||!comp.confirmed||pay?.gross==null),
      record.reconciliation.payrollCoverageConfirmed&&action('差額照合の確認を取り消す',()=>save({type:'reconcile',reconciliation:blankReconciliation()}),locked||!!draft||!!recon),
      recon&&section('差額の詳細照合',[
       paragraph('明細の額面に含む非課税分などは控除、明細の額面にない課税支給などは加算します。該当なしを確認したら0円を入力してください。'),
       ...[['excludedFromTaxable','票の給与収入に含まれない額面（控除）'],['notInPayrollGross','明細額面に含まれない課税支給額（加算）']].map(([k,l])=>jsxs('label',{style:{display:'grid',gap:4},children:[l,jsx('input',{style:input,inputMode:'numeric',value:recon[k],disabled:locked,onChange:e=>{setRecon(o=>({...o,[k]:e.target.value}));setReconConfirmed(false);}})]},k)),
       check('その年の給与・賞与の入力範囲と原本に基づく差額の内訳を確認しました。',reconConfirmed,setReconConfirmed,locked),
       action('照合内容を保存',saveReconciliation,locked||!reconConfirmed,true),action('照合を取消',()=>{if(window.confirm('未保存の入力を破棄しますか？')){setRecon(null);setReconConfirmed(false);}},saving)
      ])
     ]),
     section('税金・控除（票の記載額）',[
      line('源泉徴収税額',yen(comp.withholdingTax)),line('社会保険料等の金額',yen(comp.socialInsuranceTotal)),
      paragraph('独立した票の既知の金額のみ。未入力は0円として扱いません。'),
      ...record.slips.map(s=>jsx('details',{children:jsxs(React.Fragment,{children:[jsx('summary',{children:s.payerLabel+'の記載額'}),...amounts.slice(1).map(k=>line(labels[k],yen(s[k])))]})},s.id))
     ])
    ]}),
    (details.recorded>0||details.excluded>0)&&section('税金・控除（給与・賞与明細）',[
     paragraph('記録時の基本額と一致する内訳 '+details.recorded+'件 ／ 金額入力のある支給記録 '+details.eligible+'件。再確認・形式不正で除外 '+details.excluded+'件。'),
     ...detailKeys.map(k=>line(detailLabels[k],yen(details.amounts[k].value)+'（'+details.amounts[k].count+'/'+details.eligible+'件）')),
     paragraph('記録済みの支給分のみの合計です。源泉徴収票とは合算せず、家計の支出にも加えません。基本額との一致は過去の変更履歴を証明しません。')
    ]),
    jsx(AnnualTrend,{year,person,uid,currentMonth,sessionCurrent,selected:loaded,theme:h},year+':'+uid+':'+currentMonth+':'+refresh),
    legacyPanel&&jsx('details',{children:jsxs(React.Fragment,{children:[jsx('summary',{children:'従来の年収・月別明細集計'}),legacyPanel(year)]})})
   ]})
  ]});
 };
}
