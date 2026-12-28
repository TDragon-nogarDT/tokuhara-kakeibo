import pathlib,sys
root=pathlib.Path(sys.argv[1])
def edit(name,fn):
 p=root/name
 s=p.read_text()
 p.write_text(fn(s))
def once(s,a,b):
 assert s.count(a)==1, a[:120]
 return s.replace(a,b,1)
def finance(s):
 s=once(s,'const addCategory=(row,shared)=>{','const addCategory=(row,shared,monthly)=>{')
 s=once(s,'      existing.total+=part.total;categories.set(key,existing);','''      existing.total+=part.total;categories.set(key,existing);
      const m=monthly.get(key)||{category:part.category,...(part.subcategory?{subcategory:part.subcategory}:{}),total:0};
      m.total+=part.total;monthly.set(key,m);''')
 s=once(s,'''    for(const r of joint.variableExpenses)if(!r.isIncome)addCategory(r,true);
    for(const p of people)for(const r of personal[p].expenses)if(!r.isIncome)addCategory(r,false);
    out.months.push({month,income:summary.income,netSpending:summary.netSpending,net:summary.net});''','''    const monthly=new Map();
    for(const r of joint.variableExpenses)if(!r.isIncome)addCategory(r,true,monthly);
    for(const p of people)for(const r of personal[p].expenses)if(!r.isIncome)addCategory(r,false,monthly);
    out.months.push({month,income:summary.income,netSpending:summary.netSpending,net:summary.net,breakdown:b,variableParts:[...monthly.values()]});''')
 return s+'''
// Compare only the intersection of fully comparable, elapsed calendar-use months.
// Never infer missing months or treat a missing year as zero.
export function buildHouseholdYearComparison({year,currentMonth,currentOverview,previousOverview}={}){
  const keys=['income','netSpending','net'];
  const blank=()=>({income:0,netSpending:0,net:0,breakdown:{}});
  const out={pairs:[],excluded:[],eligible:0,current:blank(),previous:blank(),metrics:null,categories:[]};
  if(!/^\\d{4}$/.test(year)||!reportMonthKey(currentMonth)||Number(year)<2)return out;
  const priorYear=String(Number(year)-1).padStart(4,'0');
  const byMonth=q=>new Map((q?.months||[]).map(m=>[m.month,m]));
  const curr=byMonth(currentOverview),prev=byMonth(previousOverview),groups=new Map();
  const valid=m=>m&&!m.reason&&keys.every(k=>typeof m[k]==='number'&&Number.isFinite(m[k]))&&m.breakdown&&Array.isArray(m.variableParts);
  const compare=(current,previous)=>({current,previous,delta:current-previous,rate:previous>0?(current-previous)/previous:null});
  const sum=(target,m,side)=>{
    for(const k of keys)target[k]+=m[k];
    for(const [k,v] of Object.entries(m.breakdown))target.breakdown[k]=(target.breakdown[k]||0)+v;
    for(const p of m.variableParts){
      const id=p.category==='dining'?'food':p.category;
      const g=groups.get(id)||{category:id,current:0,previous:0,parts:new Map()};
      const key=JSON.stringify([p.category,p.subcategory||null]);
      const d=g.parts.get(key)||{category:p.category,subcategory:p.subcategory||null,current:0,previous:0};
      g[side]+=p.total;d[side]+=p.total;g.parts.set(key,d);groups.set(id,g);
    }
  };
  for(let i=1;i<=12;i++){
    const suffix='-'+String(i).padStart(2,'0'),month=year+suffix,prior=priorYear+suffix;
    if(month>currentMonth)break;
    if(month===currentMonth){out.excluded.push({month,reason:'当月は途中経過のため対象外'});break;}
    out.eligible++;
    const a=curr.get(month),b=prev.get(prior);
    if(!valid(a)){out.excluded.push({month,reason:'対象年：'+(a?.reason||'記録不足')});continue;}
    if(!valid(b)){out.excluded.push({month,reason:'前年：'+(b?.reason||'記録不足')});continue;}
    out.pairs.push({month,priorMonth:prior,...Object.fromEntries(keys.map(k=>[k,compare(a[k],b[k])]))});
    sum(out.current,a,'current');sum(out.previous,b,'previous');
  }
  if(out.pairs.length){
    out.metrics=Object.fromEntries(keys.map(k=>[k,compare(out.current[k],out.previous[k])]));
    out.categories=[...groups.values()].map(g=>({category:g.category,...compare(g.current,g.previous),parts:[...g.parts.values()].map(d=>({...d,...compare(d.current,d.previous)})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  }
  return out;
}
'''
edit('finance-core.mjs',finance)
def html(s):
 s=once(s,'buildHouseholdYearOverview, expenseCategoryParts','buildHouseholdYearOverview, buildHouseholdYearComparison, expenseCategoryParts')
 s=once(s,'function tkPayrollReleaseAllowed(){return window.APP_VERSION==="v2026.12.28.ANNUAL-ANALYSIS-RC17"','function tkPayrollReleaseAllowed(){return window.APP_VERSION==="v2026.12.28.ANNUAL-COMPARE-RC18"')
 # Insert the new section after the existing annual report within its parent.
 s=once(s,'children:q.months.map(m=>u.jsxs("div",{style:{borderTop:', 'children:q.months.map(m=>u.jsxs("div",{style:{borderTop:') # anchor check
 end=''' ]});
}

function TkCategoryAnalysis'''
 s=once(s,end,''' ,!pending&&u.jsx(TkAnnualYearComparison,{year,current,master,overview:q},year)
 ]});
}

function TkAnnualYearComparison({year,current,master,overview}){
 const [enabled,setEnabled]=A.useState(false),[refresh,setRefresh]=A.useState(0),[state,setState]=A.useState({key:null,loading:false,records:{},personal:{},errors:0});
 const priorYear=String(Number(year)-1),months=overview.months.filter(m=>!m.reason&&m.month<current).map(m=>priorYear+m.month.slice(4));
 const key=year+":"+current+":"+months.join(",")+":"+refresh;
 A.useEffect(()=>{
   if(!enabled)return;
   let active=true;
   setState({key,loading:true,records:{},personal:{},errors:0});
   (async()=>{const records={},personal={};let errors=0;
     const read=async k=>{try{const v=await Dt(k,true);if(v?.offline)throw Error("offline");return v?JSON.parse(v.value):null;}catch{errors++;return null;}};
     for(const month of months){
       if(!active)return;
       const joint=await read(pr(month));
       if(!joint)continue;
       records[month]=joint;
       const [tocchan,sae]=await Promise.all(["tocchan","sae"].map(p=>read("personal_"+month+"_"+p)));
       personal[month]={tocchan,sae};
     }
     if(active)setState({key,loading:false,records,personal,errors});
   })();
   return()=>{active=false};
 },[enabled,key]);
 const pending=enabled&&(state.key!==key||state.loading);
 const prior=state.key===key&&!pending?buildHouseholdYearOverview({year:priorYear,currentMonth:current,records:state.records,personalRecords:state.personal,master,recurringByMonth:Object.fromEntries(Object.entries(state.personal).map(([month,data])=>[month,Object.fromEntries(["tocchan","sae"].map(p=>[p,__tkRecurringForMonth(master,p,month,data?.[p]?._recurringSnapshot)]))]))}):null;
 const q=buildHouseholdYearComparison({year,currentMonth:current,currentOverview:overview,previousOverview:prior});
 const fmt=n=>(n>0?"+":"")+se(n);
 const label=p=>(Object.hasOwn(tkCategorySubs[p.category]||{},p.subcategory)?tkCategorySubs[p.category][p.subcategory]:null)||(p.category==="dining"?"外食・中食（詳細未設定）":p.category==="unclassified"?"未分類・内訳未確定":"詳細未設定");
 const cols={display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:5,textAlign:"right",overflowWrap:"anywhere"};
 const row=(name,m)=>u.jsxs("div",{style:{borderTop:`1px solid ${h.glassBorder}`,padding:"8px 0",fontSize:12},children:[u.jsx("div",{style:{fontWeight:700,marginBottom:5,color:h.t1},children:name}),u.jsxs("div",{style:cols,children:[u.jsx("span",{children:se(m.previous)}),u.jsx("span",{children:se(m.current)}),u.jsxs("strong",{style:{color:h.t1},children:[fmt(m.delta),m.rate!==null&&u.jsx("div",{style:{fontSize:10,color:h.t2},children:(m.rate>0?"+":"")+(m.rate*100).toFixed(1)+"%"})]})]})]},name);
 const headers=u.jsxs("div",{style:{...cols,fontSize:11,color:h.t2},children:[u.jsx("span",{children:priorYear+"年"}),u.jsx("span",{children:year+"年"}),u.jsx("span",{children:"増減"})]});
 return u.jsxs("section",{style:{marginTop:16,borderTop:`1px solid ${h.glassBorder}`,paddingTop:12},children:[
 u.jsx("div",{style:{fontSize:14,fontWeight:800,marginBottom:6},children:"前年比・支出傾向（同月比較）"}),
 u.jsx("p",{style:{fontSize:11,color:h.t2,lineHeight:1.6},children:"両年の記録が揃った同じ月だけを比較します。当月・未来月は対象外。未取得や未入力を0円にせず、年換算もしません。"}),
 !enabled?u.jsx("button",{type:"button",className:"press",style:{..._e({padding:10,borderRadius:10}),width:"100%",color:h.t1,fontWeight:700},onClick:()=>setEnabled(true),children:"前年比を表示"}):pending?u.jsx("p",{style:{color:h.t2,fontSize:12},children:"前年の記録を取得中…"}):u.jsxs("div",{children:[
 u.jsxs("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,marginBottom:8},children:[u.jsx("strong",{style:{fontSize:12},children:`比較対象 ${q.pairs.length} / ${q.eligible} ヶ月`}),u.jsx("button",{type:"button",className:"press",style:{..._e({padding:7,borderRadius:8}),color:h.t1,fontSize:11},onClick:()=>setRefresh(n=>n+1),children:"再取得"})]}),
 state.errors>0&&u.jsx("p",{style:{fontSize:11,color:h.warning},children:`前年記録の取得エラー ${state.errors}件（集計外）`}),
 !q.metrics?u.jsx("p",{style:{fontSize:12,color:h.warning},children:"比較可能な同月がありません。"}):u.jsxs("div",{children:[
 headers,row("手取り収入",q.metrics.income),row("支出純額",q.metrics.netSpending),row("収支（貯蓄振替前）",q.metrics.net),
 u.jsx("div",{style:{fontSize:13,fontWeight:800,marginTop:12,marginBottom:6},children:"支出の増減内訳"}),
 ...[["共同固定費","jointFixed"],["共同サブスク","subscriptions"],["共同変動費","jointVariable"],["とっくん・定期費","tocchanRecurring"],["とっくん・変動費","tocchanVariable"],["さえさん・定期費","saeRecurring"],["さえさん・変動費","saeVariable"],["その他収入（支出から控除）","otherIncome"],["通常変動費（参考）","ordinaryVariable"],["特別変動費（参考）","specialVariable"]].map(([name,k])=>{const a=q.current.breakdown[k]*(k==="otherIncome"?-1:1),b=q.previous.breakdown[k]*(k==="otherIncome"?-1:1);return row(name,{current:a,previous:b,delta:a-b,rate:b>0?(a-b)/b:null});}),
 u.jsx("div",{style:{fontSize:13,fontWeight:800,marginTop:12,marginBottom:6},children:"品目別の増減（変動費）"}),
 q.categories.length?q.categories.map(g=>{const category=reportCategories.find(c=>c.id===g.category);return u.jsxs("details",{style:{marginBottom:4},children:[u.jsx("summary",{style:{cursor:"pointer"},children:row((category?.icon||"")+" "+(category?.label||"未分類"),g)}),u.jsx("div",{style:{paddingLeft:12},children:g.parts.map(p=>u.jsx("div",{children:row(label(p),p)},JSON.stringify([p.category,p.subcategory])))})]},g.category);}):u.jsx("p",{style:{fontSize:12},children:"対象の変動費なし"}),
 u.jsx("p",{style:{fontSize:11,color:h.t2,lineHeight:1.6},children:"金額差は対象年－前年。増減率は前年額が正の場合のみ表示。品目は変動費の登録額（返金含む、その他収入除外）で、過去の小分類を推測しません。"}),
 u.jsxs("details",{children:[u.jsx("summary",{style:{fontSize:12,cursor:"pointer",fontWeight:700},children:"比較対象月の収支"}),headers,...q.pairs.map(p=>row(p.month.slice(5)+"月 収支",p.net))]})
 ]}),
 q.excluded.length>0&&u.jsxs("details",{style:{marginTop:8},children:[u.jsx("summary",{style:{fontSize:12,cursor:"pointer",fontWeight:700},children:"比較対象外の理由"}),...q.excluded.map(m=>u.jsx("div",{style:{fontSize:11,color:h.t2,padding:"5px 0"},children:m.month+"："+m.reason},m.month))]})
 ]})
 ]});
}

function TkCategoryAnalysis''')
 return s
edit('index.html',html)
for f in ['check-guarded-app-browser.mjs','check-release-monthly-ledger-browser.mjs','check-release-annual-ledger-browser.mjs']:
 edit('ci/payroll-import/'+f,lambda s:once(s,'|ANNUAL-ANALYSIS-RC17)','|ANNUAL-ANALYSIS-RC17|ANNUAL-COMPARE-RC18)'))
def unit(s):
 return s+'''
const {buildHouseholdYearComparison}=await import(pathToFileURL(path.resolve(root,'finance-core.mjs')).href);
const previous='2025-11';
const prevPersonal=structuredClone(priorPersonal);
prevPersonal.tocchan.income=100000;
const prevJoint=structuredClone(histor);
prevJoint.variableExpenses=[{total:1000,category:'dining'},{total:-200,category:'entertainment'}];
const prevOverview=buildHouseholdYearOverview({...annualInput,year:'2025',records:{[previous]:prevJoint,'2025-12':prevJoint,'2025-10':prevJoint},personalRecords:{[previous]:prevPersonal,'2025-12':prevPersonal,'2025-10':prevPersonal}});
const cInput={year:'2026',currentMonth:f.month,currentOverview:annual2,previousOverview:prevOverview};
const cBefore=JSON.stringify(cInput),c=buildHouseholdYearComparison(cInput);
assert.equal(c.eligible,11);assert.equal(c.pairs.length,1);assert.equal(c.pairs[0].month,'2026-11');assert.equal(c.pairs[0].priorMonth,previous);
assert.equal(c.current.income,230000);assert.equal(c.previous.income,210000);
assert.equal(c.current.netSpending,14300);assert.equal(c.previous.netSpending,11300);
assert.equal(c.metrics.netSpending.delta,3000);assert.equal(c.metrics.netSpending.rate,3000/11300);
assert.equal(c.metrics.net.delta,17000);
const food=c.categories.find(g=>g.category==='food');assert.equal(food.current,3800);assert.equal(food.previous,1000);
assert.equal(food.delta,2800);assert.equal(food.parts.find(p=>p.category==='dining').previous,1000);
const refund=c.categories.find(g=>g.category==='entertainment');assert.equal(refund.current,0);assert.equal(refund.previous,-200);assert.equal(refund.rate,null);
assert(c.excluded.some(m=>m.month===f.month&&m.reason.includes('途中')));
assert(c.excluded.some(m=>m.month==='2026-10'&&m.reason.startsWith('対象年')));
assert.equal(JSON.stringify(cInput),cBefore);
const empty=buildHouseholdYearComparison({...cInput,previousOverview:{months:[]}});
assert.equal(empty.pairs.length,0);assert.equal(empty.metrics,null);assert.deepEqual(empty.categories,[]);
assert(empty.excluded.some(m=>m.month===f.prior&&m.reason.startsWith('前年')));
assert.equal(buildHouseholdYearComparison({...cInput,year:'2027'}).eligible,0);
assert.equal(buildHouseholdYearComparison({...cInput,currentMonth:'2027-01'}).eligible,12);
assert.equal(annual2.months.find(m=>m.month===f.prior).variableParts.reduce((n,p)=>n+p.total,0),4300);
console.log('PASS: same elapsed months only, prior-year gaps, signed refunds, legacy dining grouping, zero/negative base, no imputation, no mutation');
'''
edit('ci/check-unified-report.mjs',unit)
def browser(s):
 s=once(s,"assert(mode===undefined||mode==='--annual-only');","assert(mode===undefined||mode==='--annual-only'||mode==='--yoy-only');")
 s=once(s,'''  reset();
  const context=''', '''  reset();
  if(mode==='--yoy-only'){
   const current='2026-11',prior='2025-11';
   for(const m of [current,prior]){
    records.set('tokuhara-month-'+m+'-v2',JSON.stringify({...fixture.joint,_masterSnapshot:fixture.master,variableExpenses:m===prior?[]:fixture.joint.variableExpenses}));
    records.set('personal_'+m+'_tocchan',JSON.stringify({...fixture.personalA,income:m===prior?100000:120000,_recurringSnapshot:[]}));
    records.set('personal_'+m+'_sae',JSON.stringify({...fixture.personalB,_recurringSnapshot:[]}));
   }
  }
  const context=''')
 s=once(s,"   if(mode==='--annual-only'){","""   if(mode==='--yoy-only'){
    await navigate(page,'レポート');await click(page,'年間');
    await visible(page,'比較可能 2 / 12 ヶ月');
    await click(page,'前年比を表示');await visible(page,'比較対象 1 / 11 ヶ月',true);
    const panel=page.locator('section').filter({has:page.getByText('前年比・支出傾向（同月比較）',{exact:true})}).last();
    const incomeRow=panel.getByText('手取り収入',{exact:true}).locator('..');
    await incomeRow.getByText('¥210,000',{exact:true}).waitFor({state:'visible'});
    await incomeRow.getByText('¥230,000',{exact:true}).waitFor({state:'visible'});
    assert((await incomeRow.innerText()).includes('+¥20,000'));
    const spendingRow=panel.getByText('支出純額',{exact:true}).locator('..');
    assert((await spendingRow.innerText()).includes('+¥3,800'));
    await visible(page,'品目別の増減（変動費）',true);
    await page.locator('summary').filter({hasText:'比較対象外の理由'}).click();
    await visible(page,'2026-12：当月は途中経過のため対象外',true);
    assert.equal(writes.length,0,'comparison must be read only');
    assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS: prior-year same-month comparison, category and exclusion UI, read-only '+width);
    continue;
   }
   if(mode==='--annual-only'){""")
 s=once(s,"    await click(page,'月次');await visible(page,'家族全体の収支');","""    await click(page,'前年比を表示');await visible(page,'比較対象 0 / 11 ヶ月',true);
    await visible(page,'比較可能な同月がありません。',true);
    await click(page,'月次');await visible(page,'家族全体の収支');""")
 s=once(s,"console.log(mode==='--annual-only'?", "console.log(mode==='--yoy-only'?'PASS: year-over-year acceptance on mobile and desktop, synthetic data only':mode==='--annual-only'?")
 return s
edit('ci/check-app-flow-browser.mjs',browser)

edit('ci/check-personal-recurring.mjs',lambda s:once(s,"assert.equal([...html.matchAll(/\\b__tkRecurringForMonth\\(/g)].length,7);","assert.equal([...html.matchAll(/\\b__tkRecurringForMonth\\(/g)].length,8);"))
