// Review-first editor. Never persists files, source text, names or PDF candidates.
// The root supplies the existing verified household writer and live auth check.
import {createIsolatedReader} from './isolated-client.mjs';
import {targetPayrollSheet,proposeMonthlyValues} from './core.mjs';
import {detailLabels,detailKeys,signedDetailKeys,detailKinds,readDetails,detailsMatch,detailDraft,makeDetailsPatch,validateDetailsTransition,basisOf,parseDetailDraft} from './payroll-details.mjs';
import {payrollFormStyles,pdfPrivacy,pdfReadMessage,registerPayrollDraftGuard} from './payroll-form-ui.mjs';

export const monthlyKeys=['grossIncome','income','grossBonus','bonus'];
const validAmount=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e9;
const validMonth=s=>typeof s==='string'&&/^(?:19\d\d|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/.test(s)&&s.slice(0,4)!=='9999';
const own=(o,k)=>Object.hasOwn(o??{},k);
export function incomeSignature(record){
 return JSON.stringify([...monthlyKeys,"payrollDetailsV1","payrollDetailRevisionV1"].map(k=>own(record,k)?[true,record[k]]:[false]));
}
export function incomeDraft(record){
 return Object.fromEntries(monthlyKeys.map(k=>[k,own(record,k)&&record[k]!=null?String(record[k]):'']));
}
export function incomePatch(record,draft){
 const out={};
 for(const k of monthlyKeys){
  const str=draft[k];
  if(typeof str!=='string')throw Error('amount');
  // An empty field means unchanged; an explicit zero is an intentional value.
  if(str===''||str===incomeDraft(record)[k])continue;
  if(!/^\d{1,10}$/.test(str)||!validAmount(Number(str)))throw Error('amount');
  out[k]=Number(str);
 }
 return out;
}
export function reviewedIncomeRecord(record,patch,guard,{month,person,uid,allowDetails=false}){
 if(!guard||!uid||guard.month!==month||guard.person!==person||guard.uid!==uid||
    !['tocchan','sae'].includes(person)||guard.baseline!==incomeSignature(record))throw Error('scope');
 if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).length===0||Object.keys(patch).some(k=>k==='payrollDetailsV1'?!allowDetails:!monthlyKeys.includes(k)||!validAmount(patch[k])))throw Error('patch');
 const next={...record,...patch};
 validateDetailsTransition(record,next,month,{allowDetails,hasDetailPatch:own(patch,"payrollDetailsV1")});
 return next;
}
const groups=[{kind:'salary',title:'給与',keys:['grossIncome','income']},{kind:'bonus',title:'賞与',keys:['grossBonus','bonus']}];
const labels={grossIncome:'給与・額面（任意）',income:'給与・手取り',grossBonus:'賞与・額面（任意）',bonus:'賞与・手取り'};
const format=v=>v==null||v===''?'未入力':Number(v).toLocaleString('ja-JP')+'円';
// A review may fill blanks, but must not silently overwrite an existing
// amount (including an explicit 0) in a historical record or unsaved draft.
export function pdfSupplementPlan(current,candidates,registered=current){
 const conflicts=[],changes={};
 for(const [k,n] of Object.entries(candidates)){
  if(!Number.isSafeInteger(n)||Math.abs(n)>1e9)throw Error('候補金額が不正です');
  const prior=current[k];
  if(typeof prior!=='string')throw Error('入力欄が不正です');
  const previous=registered[k];
  if(typeof previous!=='string')throw Error('登録済み金額が不正です');
  const differs=value=>value!==''&&(!/^-?\d{1,10}$/.test(value)||Number(value)!==n);
  if(differs(prior)||(prior===''&&differs(previous))){conflicts.push(k);}
  if(prior===''||differs(prior))changes[k]=n;
 }
 return {conflicts,changes};
}

function monthShift(month,offset){
 const [y,m]=month.split('-').map(Number),n=(y*12+m-1)+offset;
 return Math.floor(n/12)+'-'+String(n%12+1).padStart(2,'0');
}
export function createMonthlyIncomeEditor(React,{jsx,jsxs},readerFactory=createIsolatedReader){
 return function MonthlyIncomeEditor({record,month,person,uid,sessionCurrent,onSave,onClose,theme:h,accent,detailsEnabled=false,loadLedger=null}){
  const [initial]=React.useState(()=>incomeDraft(record));
  const [baseline]=React.useState(()=>incomeSignature(record));
  const [scope]=React.useState(()=>({month,person,uid,baseline}));
  const [draft,setDraft]=React.useState(initial);
  const [originalDetails]=React.useState(()=>{try{return readDetails(record,month);}catch{return null;}});
  const [detailsDraft,setDetailsDraft]=React.useState(()=>Object.fromEntries(detailKinds.map(k=>[k,detailDraft(originalDetails?.[k])])));
  const [intents,setIntents]=React.useState({salary:'keep',bonus:'keep'}),[detailOpen,setDetailOpen]=React.useState({});
  const resetIntent=k=>setIntents(old=>({...old,[k]:'keep'}));

  const [ledger,setLedger]=React.useState(null),[ledgerError,setLedgerError]=React.useState(false);
  React.useEffect(()=>{if(!loadLedger)return;let live=true;
   loadLedger({month,person,uid}).then(result=>{if(!live)return;const stored=result.expectedPersonal===null?{income:0,expenses:[]}:JSON.parse(result.expectedPersonal);if(JSON.stringify(stored)!==JSON.stringify(record))throw Error('scope');setLedger(result);}).catch(()=>{if(live)setLedgerError(true);});
   return()=>{live=false};
  },[month,person,uid]);
  const ledgerPending=!!loadLedger&&!ledger,staleKinds=detailKinds.filter(k=>ledger?.states[k]==='stale');
  const [pending,setPending]=React.useState(null);
  const [payMonth,setPayMonth]=React.useState('');
  const [confirmed,setConfirmed]=React.useState(false),[allowReplace,setAllowReplace]=React.useState(false);
  const [notice,setNotice]=React.useState('');
  const [pdfNotice,setPdfNotice]=React.useState(null);
  const [saving,setSaving]=React.useState(false),[saveUncertain,setSaveUncertain]=React.useState(false);
  const fileInputs=React.useRef({}),reader=React.useRef(null),seq=React.useRef(0),mounted=React.useRef(false),busy=React.useRef(false);
  const stale=baseline!==incomeSignature(record)||scope.month!==month||scope.person!==person||scope.uid!==uid||!uid;
  const usable=()=>mounted.current&&!stale&&!ledgerPending&&sessionCurrent(uid);
  const cancelRead=()=>{seq.current++;reader.current?.cancel();reader.current=null;};
  const clearReview=()=>{setPdfNotice(null);cancelRead();setPending(null);setPayMonth('');setConfirmed(false);setAllowReplace(false);};
  React.useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;cancelRead();};},[]);
  React.useLayoutEffect(()=>{if(stale){clearReview();setNotice('対象または登録金額が変わりました。閉じて開き直してください。');}},[stale]);
  const choose=async(e,kind)=>{
   const file=e.currentTarget.files?.[0];e.currentTarget.value='';
   if(!readerFactory||!file||busy.current||!usable())return;
   clearReview();const id=seq.current;setNotice('');setPending({kind,status:'reading'});
   try{
    reader.current=readerFactory();
    const result=await reader.current.read(file,kind);
    if(id!==seq.current||!usable())return;
    if(result.status!=='review'){setPending(null);setPdfNotice({kind,text:pdfReadMessage(result.reason,result.diagnostic)});return;}
    if(!['gross','net',...(detailsEnabled?detailKeys:[])].some(k=>result.fields[k].state==='candidate')){setPending(null);setPdfNotice({kind,text:pdfReadMessage('no-amount')});return;}
    setPayMonth(result.payMonth.state==='candidate'?result.payMonth.value:'');
    setPdfNotice({kind,text:result.kindState==='user-confirm'?'明細の種類を自動判定できませんでした。下のPDF確認欄で原本の種別・金額を確認してください。':'読み取り候補があります。下のPDF確認欄で原本と照合してください。'});
    setPending({kind,status:'review',detectedMonth:result.payMonth.state==='candidate',kindUnconfirmed:result.kindState==='user-confirm',fields:result.fields});
   }catch{if(id===seq.current&&usable()){setPending(null);setPdfNotice({kind,text:pdfReadMessage('pdf-unreadable')});}}
  };
  let target=null,proposal=null,detailProposal={},conflictingKeys=[];
  if(pending?.status==='review'&&validMonth(payMonth)){
   try{
    target=targetPayrollSheet(pending.kind,payMonth);
    if(target===month){
     const basic=pdfSupplementPlan(draft,proposeMonthlyValues(pending.kind,payMonth,month,{},Object.fromEntries(['gross','net'].map(k=>[k,pending.fields[k].state==='candidate'?pending.fields[k].value:null]))).changes,initial);
     const detail=detailsEnabled?pdfSupplementPlan(detailsDraft[pending.kind],Object.fromEntries(detailKeys.filter(k=>pending.fields[k]?.state==='candidate').map(k=>[k,pending.fields[k].value])),detailDraft(originalDetails?.[pending.kind])):{conflicts:[],changes:{}};
     proposal=basic.changes;detailProposal=detail.changes;conflictingKeys=[...basic.conflicts,...detail.conflicts];
    }
   }catch{}
  }
  const apply=()=>{
   if(!usable()||busy.current||!confirmed||!proposal||(conflictingKeys.length&&!allowReplace))return;
   setDraft(old=>({...old,...Object.fromEntries(Object.entries(proposal).map(([k,v])=>[k,String(v)]))}));
   if(detailsEnabled){
    const values=Object.fromEntries(Object.entries(detailProposal).map(([k,v])=>[k,String(v)]));
    if(Object.keys(values).length){setDetailsDraft(old=>({...old,[pending.kind]:{...old[pending.kind],...values}}));setDetailOpen(old=>({...old,[pending.kind]:true}));}
    if(Object.keys(proposal).length||Object.keys(values).length)resetIntent(pending.kind);
   }
   const changed=Object.keys(proposal).length+Object.keys(detailProposal).length;clearReview();setNotice(changed?'候補を入力欄に反映しました。金額をご確認のうえ保存してください。':'読み取れた金額は入力欄と一致しています。変更はありません。');
  };
  let patch=null,invalid=false,detailError='';
  try{patch=incomePatch(record,draft);}catch{invalid=true;}
  if(!invalid){
   try{
    if(!originalDetails)throw Error('保存済みの控除内訳を確認できません。入力を中止してください。');
    if(detailsEnabled)patch={...patch,...makeDetailsPatch(record,{...record,...patch},detailsDraft,intents,month,new Date().toISOString())};
    validateDetailsTransition(record,{...record,...patch},month,{allowDetails:detailsEnabled,hasDetailPatch:own(patch,'payrollDetailsV1')});
   }catch(e){detailError=String(e.message||e);}
  }

  const merged={...incomeDraft(record),...Object.fromEntries(Object.entries(patch??{}).map(([k,v])=>[k,String(v)]))};
  // Do not silently treat blank as zero; if both recorded, require coherent pairs.
  const inconsistent=groups.some(({keys:[gross,net]})=>merged[gross]!==''&&merged[net]!==''&&Number(merged[gross])>0&&Number(merged[net])>Number(merged[gross])&&(own(patch,gross)||own(patch,net)));
  const dirty=!!pending||JSON.stringify(draft)!==JSON.stringify(initial)||detailKinds.some(k=>JSON.stringify(detailsDraft[k])!==JSON.stringify(detailDraft(originalDetails?.[k]))||intents[k]!=='keep');
  React.useEffect(()=>{if(!dirty||saving)return;const f=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',f);return()=>window.removeEventListener('beforeunload',f);},[dirty,saving]);
  React.useLayoutEffect(()=>registerPayrollDraftGuard(()=>!busy.current&&(!dirty||window.confirm("未保存の入力を破棄しますか？"))),[dirty]);
  const save=async(reset=false)=>{
   if(!usable()||busy.current||saveUncertain||pending)return;
   if(reset===true){
    if(!staleKinds.length||!originalDetails||!window.confirm('古い控除内訳を取り消します。給与・賞与の基本額と過去の履歴は残します。よろしいですか？'))return;
   }else if(staleKinds.length||invalid||!!detailError||inconsistent||!Object.keys(patch??{}).length)return;
   const sending=reset===true?{payrollDetailsV1:{...originalDetails,...Object.fromEntries(staleKinds.map(k=>[k,null]))}}:patch;
   busy.current=true;setSaving(true);setNotice('');
   try{const ok=await onSave(person,sending,{...scope,...(loadLedger?{ledger,reconfirmStale:reset===true}:{})});if(!mounted.current)return;if(ok===true){onClose();return;}setSaveUncertain(true);setNotice('保存結果を確認できませんでした。再送せず、画面を再読み込みして登録内容を確認してください。');}
   catch{if(mounted.current){setSaveUncertain(true);setNotice('保存結果を確認できませんでした。再送せず、画面を再読み込みして登録内容を確認してください。');}}
   finally{busy.current=false;if(mounted.current)setSaving(false);}
  };
  const {button,primary,control,section}=payrollFormStyles(h,accent);
  const disabled=stale||saving||saveUncertain||ledgerPending||!!staleKinds.length;
  const action=(title,fn,opts={})=>jsx('button',{type:'button',onClick:fn,disabled:opts.disabled,style:{...(opts.primary?primary:button),opacity:opts.disabled?.55:1,...opts.style},children:title});
  return jsxs('section',{'aria-label':'収入入力',style:{marginTop:12,display:'grid',gap:10,color:h.t1,fontSize:13},children:[
   jsx('strong',{children:(person==='tocchan'?'とっくん':'さえさん')+'｜'+month+' に使う収入'}),
   jsx('p',{style:{margin:0,color:h.t2,lineHeight:1.6},children:(readerFactory?pdfPrivacy+' ':'明細を見ながら金額を入力してください。')+'基本金額は空欄で変更せず、0円は「0」と入力してください。'}),
   ledgerPending&&jsx('p',{role:'status',children:ledgerError?'履歴を確認できません。閉じて再読み込みしてください。':'最新版の給与・賞与履歴を確認しています…'}),
   staleKinds.length>0&&jsxs('div',{role:'alert',style:section,children:[jsx('strong',{children:'旧版の控除内訳があります'}),jsx('p',{children:staleKinds.map(k=>k==='salary'?'給与':'賞与').join('・')+'の控除内訳は集計対象外です。基本額は変えずに古い内訳を取り消してから、必要な内訳を再登録してください。'}),action('古い内訳を取り消して保存',()=>save(true),{primary:true,disabled:stale||saving||saveUncertain||!originalDetails})]}),
   ...groups.map(({kind,title,keys})=>jsxs('section',{'aria-label':title+'の入力',style:section,children:[
    jsxs('div',{style:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},children:[
     jsx('strong',{children:title+'｜'+monthShift(month,kind==='salary'?-1:0)+' 支給分'}),
     readerFactory&&action(title+'PDFから読み取る',()=>{if(usable())fileInputs.current[kind]?.click();},{disabled}),readerFactory&&jsx('input',{type:'file',accept:'application/pdf,.pdf','aria-label':title+'PDFファイル',disabled,ref:node=>{fileInputs.current[kind]=node;},onChange:e=>choose(e,kind),style:{display:'none'}})
    ]}),
    pending?.kind===kind&&pending.status==='reading'&&jsxs('div',{role:'status',style:section,children:['PDFを読み取っています…',action('読み取りを取消',()=>{clearReview();setPdfNotice({kind,text:'読み取りを取り消しました。'});})]}),
    pdfNotice?.kind===kind&&jsx('p',{role:'status',style:{margin:0,color:h.t2,lineHeight:1.5},children:pdfNotice.text}),
    jsx('div',{style:{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:8},children:keys.map(k=>jsxs('label',{style:{display:'grid',gap:4,minWidth:0,color:h.t2,fontSize:12},children:[labels[k],jsx('input',{type:'text',inputMode:'numeric',value:draft[k],disabled,'aria-label':labels[k],placeholder:'未入力',onChange:e=>{clearReview();setNotice('');resetIntent(kind);setDraft(old=>({...old,[k]:e.target.value}));},style:control})]},k))})
    ,detailsEnabled&&jsxs('div',{style:{borderTop:'1px solid '+h.glassBorder,paddingTop:8,display:'grid',gap:8},children:[
     jsx('button',{type:'button','aria-expanded':!!detailOpen[kind],onClick:()=>setDetailOpen(o=>({...o,[kind]:!o[kind]})),style:{...button,textAlign:'left'},children:'税金・控除の内訳（任意）'}),
     originalDetails?.[kind]&&jsx('span',{style:{color:h.t2},children:(!loadLedger||ledger?.states[kind]==='recorded')&&detailsMatch(originalDetails[kind],record,kind)?'記録時の基本額と一致（登録済み）':'基本額が変わりました。再確認が必要です。'}),
     detailOpen[kind]&&jsxs(React.Fragment,{children:[
      jsx('p',{style:{margin:0,color:h.t2},children:'明細に記載された金額のみ。空欄は未記録です。控除は手取りに反映済みのため支出には加えません。'}),
      ...detailKeys.map(k=>jsxs('label',{style:{display:'grid',gap:4,minWidth:0},children:[detailLabels[k],jsx('input',{type:'text',inputMode:signedDetailKeys.includes(k)?'text':'numeric','aria-label':title+'・'+detailLabels[k],disabled:disabled||intents[kind]==='remove',value:detailsDraft[kind][k],placeholder:'未記録',style:control,onChange:e=>{clearReview();resetIntent(kind);setDetailsDraft(o=>({...o,[kind]:{...o[kind],[k]:e.target.value}}));}})]},k)),
      (()=>{try{const d=parseDetailDraft(detailsDraft[kind]),b=basisOf({...record,...Object.fromEntries(Object.entries(patch??{}).filter(([k])=>monthlyKeys.includes(k)))},kind);return d.deductionTotal!==null&&b.gross!==null&&b.net!==null&&b.gross-b.net!==d.deductionTotal?jsx('p',{role:'status',style:{margin:0,color:h.t2},children:'額面－手取りと控除合計に差があります。原本の調整額等をご確認ください。'}):null;}catch{return null;}})(),
      jsxs('label',{style:{display:'flex',gap:8,alignItems:'flex-start'},children:[jsx('input',{type:'checkbox',checked:intents[kind]==='confirm',disabled:disabled||intents[kind]==='remove'||!!pending,onChange:e=>setIntents(o=>({...o,[kind]:e.target.checked?'confirm':'keep'}))}),'この支給月の基本額・内訳を原本で確認しました。']}),
      originalDetails?.[kind]&&action(intents[kind]==='remove'?'内訳の取り消しをやめる':'内訳を取り消す（基本額は残す）',()=>{clearReview();setIntents(o=>({...o,[kind]:o[kind]==='remove'?'keep':'remove'}));},{disabled}),
      intents[kind]==='remove'&&jsx('p',{role:'status',children:'保存すると、この種別の内訳を取り消します。'})
     ]})
    ]})
   ]},kind)),
   pending?.status==='review'&&jsxs('section',{'aria-label':'PDF読み取り候補',style:section,children:[
    jsx('strong',{children:(pending.kind==='salary'?'給与':'賞与')+' PDFの確認'}),
    pending.kindUnconfirmed&&jsx('p',{role:'alert',style:{margin:0,color:h.warning,fontWeight:700},children:'種別は未判定です。原本が'+(pending.kind==='salary'?'給与':'賞与')+'明細であることを確認してください。異なる場合は候補を破棄してください。'}),
    jsxs('label',{style:{display:'grid',gap:4},children:['支給月（明細の原本を確認）',jsx('input',{type:'month',value:payMonth,'aria-label':'PDFの支給月',disabled,readOnly:pending.detectedMonth,onChange:e=>{if(!pending.detectedMonth){setPayMonth(e.target.value);setConfirmed(false);setAllowReplace(false);}},style:control})]}),
    jsx('div',{children:target?'登録先：'+target+' シート':'支給月を指定してください。'}),
    target&&target!==month&&jsx('div',{role:'alert',style:{color:h.warning},children:'現在の表示月とは異なります。'+target+' のシートへ切り替え、PDFを選び直してください。'}),
    ...['gross','net'].map((key,i)=>{const k=groups.find(g=>g.kind===pending.kind).keys[i],f=pending.fields[key];return jsxs('div',{style:{padding:8,background:h.inputBg,borderRadius:8,lineHeight:1.5,overflowWrap:'anywhere'},children:[jsx('strong',{children:i===0?'額面':'手取り'}),jsx('div',{children:'登録済み：'+format(initial[k])}),jsx('div',{children:'入力欄：'+format(draft[k])}),jsx('div',{children:f.state==='candidate'?'候補：'+format(f.value):'候補なし（入力欄を維持）'})]},key);}),
    detailsEnabled&&detailKeys.some(k=>pending.fields[k]?.state==='candidate')&&jsxs('div',{style:{display:'grid',gap:5},children:[jsx('strong',{children:'税金・控除の候補（未読込欄は維持）'}),...detailKeys.filter(k=>pending.fields[k]?.state==='candidate').map(k=>jsx('div',{children:detailLabels[k]+'：'+format(detailsDraft[pending.kind][k])+' → '+format(pending.fields[k].value)},k))]}),
    proposal&&conflictingKeys.length>0&&jsxs('div',{role:'alert',style:{...section,borderColor:h.warning},children:[
     jsx('strong',{children:'入力済みの金額とPDFに差があります'}),
     jsx('p',{style:{margin:0,lineHeight:1.5},children:'差がある項目：'+conflictingKeys.map(k=>labels[k]??detailLabels[k]).join('、')+'。別の明細・合算額でないか確認してください。承認しない限り、既存金額も控除内訳も変更しません。'}),
     jsxs('label',{style:{display:'flex',gap:8,alignItems:'flex-start'},children:[jsx('input',{type:'checkbox','aria-label':'差がある入力済み金額をPDF候補に置き換える',checked:allowReplace,disabled,onChange:e=>{setAllowReplace(e.target.checked);setConfirmed(false);}}),'差がある入力済み金額をPDF候補に置き換える']})
    ]}),
    proposal&&conflictingKeys.length===0&&jsx('p',{style:{margin:0,color:h.t2},children:'入力済み金額は維持し、PDFで確認できた未入力の項目を補完します。'}),
    jsxs('label',{style:{display:'flex',gap:8,alignItems:'flex-start',lineHeight:1.5},children:[jsx('input',{type:'checkbox','aria-label':'PDF原本を確認',checked:confirmed,disabled:disabled||!proposal||!!conflictingKeys.length&&!allowReplace,onChange:e=>setConfirmed(e.target.checked)}),'本人・支給月・種別・金額を原本で確認しました。この金額をその月の合計として登録します。複数支給がある場合は合算して手入力します。']}),
    action('候補を入力欄に反映',apply,{primary:true,disabled:disabled||!proposal||!confirmed||!!conflictingKeys.length&&!allowReplace}),action('候補を破棄',()=>{clearReview();setNotice('候補を破棄しました。');})
   ]}),
   notice&&jsx('p',{role:'status',style:{margin:0,color:h.t2,lineHeight:1.5},children:notice}),
   invalid&&jsx('p',{role:'alert',style:{margin:0,color:h.warning},children:'金額は0以上の整数（10億円以下）で入力してください。'}),
   detailError&&jsx('p',{role:'alert',style:{margin:0,color:h.warning},children:detailError}),
   inconsistent&&jsx('p',{role:'alert',style:{margin:0,color:h.warning},children:'手取りが額面を超えています。明細と入力欄をご確認ください。'}),
   jsxs('div',{style:{display:'flex',gap:8,justifyContent:'flex-end'},children:[
    action(saving?'保存中…':'保存',()=>save(),{primary:true,disabled:disabled||!!pending||invalid||!!detailError||inconsistent||!Object.keys(patch??{}).length,style:{flex:1}}),
    action('取消',()=>{if(dirty&&!window.confirm('未保存の入力を破棄しますか？'))return;clearReview();onClose();},{disabled:saving})
   ]})
  ]});
 };
}
