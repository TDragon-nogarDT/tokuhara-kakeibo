from pathlib import Path
import sys
root=Path(sys.argv[1])
def once(s,a,b):
 assert s.count(a)==1,(a[:140],s.count(a))
 return s.replace(a,b,1)
def edit(p,f):
 p=root/p; p.write_text(f(p.read_text()))
core='''
// Read-only monthly budget comparison. Keep legacy food/dining budget IDs
// distinct even when category reports group them under food.
export function buildSharedBudgetReport({month,currentMonth,data,master,loaded=true}){
  if(!reportMonthKey(month)||!reportMonthKey(currentMonth))return {status:"unavailable"};
  if(month>currentMonth)return {status:"future"};
  if(!loaded)return {status:"loading"};
  const source=reportRows(data);
  if(!source)return {status:"unavailable"};
  const rows=source.filter(r=>!r.isIncome),ordinary=rows.filter(r=>!r.special);
  const actuals=new Map();
  for(const row of ordinary)for(const part of expenseCategoryParts(row)){
    actuals.set(part.category,(actuals.get(part.category)||0)+part.total);
  }
  const budget=month===currentMonth?master?.budgets:data?._masterSnapshot?.budgets;
  const known=budget!=null&&typeof budget==="object"&&!Array.isArray(budget)
    &&Object.entries(budget).every(([k,v])=>categoryIds.has(k)&&k!=="unclassified"&&Number.isSafeInteger(v)&&v>=0);
  const status=known?"ready":budget==null?"missing-budget":"invalid-budget";
  const ids=new Set([...actuals.keys(),...(known?Object.keys(budget).filter(k=>budget[k]>0):[])]);
  const categories=[...ids].map(category=>{
    const actual=actuals.get(category)||0;
    const limit=known&&Object.hasOwn(budget,category)&&budget[category]>0?budget[category]:null;
    return {category,actual,budget:limit,remaining:limit===null?null:limit-actual,rate:limit===null?null:actual/limit};
  }).sort((a,b)=>Math.max(0,-(b.remaining??0))-Math.max(0,-(a.remaining??0))||b.actual-a.actual||a.category.localeCompare(b.category));
  const limited=categories.filter(r=>r.budget!==null),totalBudget=known?limited.reduce((n,r)=>n+r.budget,0):null,
    budgetedActual=known?limited.reduce((n,r)=>n+r.actual,0):null;
  return {status,current:month===currentMonth,ordinary:reportSum(ordinary),special:reportSum(rows.filter(r=>r.special)),
    totalBudget,budgetedActual,remaining:totalBudget>0?totalBudget-budgetedActual:null,
    unbudgetedActual:known?categories.filter(r=>r.budget===null).reduce((n,r)=>n+r.actual,0):null,
    exceeded:limited.filter(r=>r.remaining<0).length,categories};
}
'''
edit('finance-core.mjs',lambda s:once(s,'/** Annual recorded variable expenses and savings settings.',core+'\n/** Annual recorded variable expenses and savings settings.'))
ui='''
function TkSharedBudgetPanel({report}){
 const title="共同変動費の予算・実績";
 const line=(label,value,color=h.t1)=>u.jsxs("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:8,flexWrap:"wrap",marginTop:6},children:[u.jsx("span",{style:{fontSize:12,color:h.t2},children:label}),u.jsx("strong",{style:{fontSize:14,color},children:value})]});
 const balance=v=>v<0?"超過 "+se(-v):"残り "+se(v);
 const rate=(v)=>Math.round(v*100)+"%";
 const bar=(v)=>u.jsx("div",{role:"presentation",style:{height:6,borderRadius:4,background:h.glassBorder,overflow:"hidden",marginTop:6},children:u.jsx("div",{style:{height:"100%",width:Math.max(0,Math.min(100,v*100))+"%",background:v>1?h.danger:v>=.8?h.warning:h.success,borderRadius:4}})});
 const hasActual=report&&["ready","missing-budget","invalid-budget"].includes(report.status);
 const ready=report?.status==="ready",hasBudget=ready&&report.totalBudget>0;
 return u.jsxs("section",{"aria-label":title,style:{..._e({padding:14,borderRadius:14,marginBottom:12})},children:[
 u.jsx("div",{style:{fontWeight:800,fontSize:14,color:h.t1},children:title}),
 u.jsx("div",{style:{fontSize:11,color:h.t3,margin:"5px 0 8px",lineHeight:1.5},children:"通常の共同変動費のみ。特別支出・収入・固定費・個人費は予算比較に含めません。返金・値引きは反映します。"}),
 hasActual?u.jsxs(A.Fragment,{children:[
 line("通常変動費 実績",se(report.ordinary)),
 line("特別支出（予算外）",se(report.special)),
 ready?u.jsxs(A.Fragment,{children:[
 u.jsx("div",{style:{fontSize:11,color:h.t3,marginTop:8},children:report.current?"現行の月次予算設定で比較（登録済み実績）":"対象月の予算記録で比較"}),
 hasBudget?u.jsxs("div",{style:{marginTop:8,padding:10,borderRadius:10,background:h.glass},children:[
 line("設定済み予算合計",se(report.totalBudget)),line("予算設定カテゴリの実績",se(report.budgetedActual)),
 line("予算差額",balance(report.remaining),report.remaining<0?h.danger:h.success),
 bar(report.budgetedActual/report.totalBudget),line("消化率",rate(report.budgetedActual/report.totalBudget)),
 line("予算超過カテゴリ",report.exceeded+"件",report.exceeded?h.danger:h.t2)
 ]}):u.jsx("div",{style:{fontSize:12,color:h.t3,marginTop:8},children:"予算の設定がありません（0円は制限なし）。"}),
 line("予算未設定カテゴリの実績",se(report.unbudgetedActual))
 ]}):u.jsx("div",{style:{fontSize:12,color:h.warning,marginTop:8,lineHeight:1.5},children:report.status==="invalid-budget"?"予算設定の値を確認できないため実績のみ表示します。":report.current?"予算設定を取得できないため実績のみ表示します。":"当時の予算記録がないため実績のみ表示します。現在の予算は遡及適用しません。"}),
 report.categories.length>0&&u.jsxs("details",{style:{marginTop:12},children:[
 u.jsx("summary",{style:{cursor:"pointer",fontSize:13,fontWeight:700,color:h.t1},children:"カテゴリ別の予算・実績（超過優先）"}),
 report.categories.map(r=>{const c=pt(r.category),label=r.category==="food"?"食費（食品・間食等）":r.category==="dining"?"外食・中食":c.label;return u.jsxs("div",{style:{padding:"10px 0",borderBottom:`1px solid ${h.glassBorder}`},children:[
 u.jsx("div",{style:{fontSize:13,fontWeight:700,color:c.color},children:c.icon+" "+label}),
 line("実績",se(r.actual)),
 r.budget===null?u.jsx("div",{style:{fontSize:11,color:h.t3,marginTop:4},children:ready?"予算未設定":"予算記録なし"}):u.jsxs(A.Fragment,{children:[line("予算",se(r.budget)),line("差額",balance(r.remaining),r.remaining<0?h.danger:h.success),bar(r.rate),line("消化率",rate(r.rate))]})
 ]},r.category)})]}),
 u.jsx("div",{style:{fontSize:11,color:h.t3,marginTop:8,lineHeight:1.5},children:"0円・未設定は制限なし。食費と外食・中食は個別の予算として比較します。"})
 ]}):u.jsx("div",{style:{fontSize:12,color:h.t3,marginTop:8},children:report?.status==="future"?"未来月は実績比較の対象外です。":report?.status==="loading"?"対象月を読み込み中…":"対象月の支出記録が未取得、または不正なため集計できません。"})
 ]});
}
'''
def html(s):
 s=once(s,'buildHouseholdYearComparison, expenseCategoryParts','buildHouseholdYearComparison, buildSharedBudgetReport, expenseCategoryParts')
 s=once(s,'function _de({expenses:t,month:e,isLocked:n,closed=n,integrityIssues:r,onDelete:o,onEdit:a,isWide:s=!1,onAddWide:l,budgets:c={},catTotals:d={}})',ui+'\nfunction _de({expenses:t,month:e,isLocked:n,closed=n,integrityIssues:r,onDelete:o,onEdit:a,isWide:s=!1,onAddWide:l,budgetReport})')
 p=s.index('Object.keys(c).length>0&&(()=>{',s.index('function _de(')); q=s.index(',(n||(r==null?void 0:r.length)>0)',p)
 s=s[:p]+'u.jsx(TkSharedBudgetPanel,{report:budgetReport})'+s[q:]
 s=once(s,'budgets:(R==null?void 0:R.budgets)||{},catTotals:(et==null?void 0:et.catTotals)||{}','budgetReport:buildSharedBudgetReport({month:C,currentMonth:eN(),data:tkMonthLoaded.current.month===C&&tkMonthLoaded.current.raw!==null?D:null,master:R,loaded:tkMonthLoaded.current.month===C&&!$})')
 s=once(s,'u.jsx(TkSpendingInsight,{insight:spendingInsight,loading:reportLoading,budgets:propMaster?.budgets})','u.jsx(TkSharedBudgetPanel,{report:buildSharedBudgetReport({month:propMonth,currentMonth:eN(),data:selectedRecord,master:propMaster,loaded:selectedMonthKnown})}),u.jsx(TkSpendingInsight,{insight:spendingInsight,loading:reportLoading})')
 # Remove redundant budget reference from pace card; the new panel has exactly matched scope.
 s=once(s,'function TkSpendingInsight({insight,loading,budgets})','function TkSpendingInsight({insight,loading})')
 s=once(s,'const comp=insight?.comparison;const budget=Object.values(budgets||{}).filter(v=>typeof v==="number"&&Number.isFinite(v)&&v>0).reduce((a,b)=>a+b,0);','const comp=insight?.comparison;')
 s=once(s,'insight.current&&budget>0&&line("設定済み予算合計（参考）",se(budget)),','')
 s=once(s,'予算合計は現行設定のため、通常費のみの見込みとは範囲が異なる場合があります。','')
 s=once(s,'window.APP_VERSION==="v2026.12.28.ANNUAL-COMPARE-RC18"','window.APP_VERSION==="v2026.12.28.BUDGET-ANALYSIS-RC19"')
 return s
edit('index.html',html)
edit('ci/check-finance.mjs',lambda s:once(once(s,"&&card.includes('¥10000')",""),'estimate, comparable amount, budget reference and unavailable state','estimate, comparable amount and unavailable state'))
for p in ['check-guarded-app-browser.mjs','check-release-monthly-ledger-browser.mjs','check-release-annual-ledger-browser.mjs']:
 edit('ci/payroll-import/'+p,lambda s:once(s,'|ANNUAL-COMPARE-RC18)', '|ANNUAL-COMPARE-RC18|BUDGET-ANALYSIS-RC19)'))
tests='''
const {buildSharedBudgetReport}=await import(pathToFileURL(path.resolve(root,'finance-core.mjs')).href);
const budgetInput={month:f.month,currentMonth:f.month,master:{budgets:{food:3000,dining:1000,daily:0,health:100}},data:{variableExpenses:[
 {total:4000,category:'food',items:[{total:3500,category:'food'},{total:500,category:'dining'}]},
 {total:-100,category:'food'}, {total:700,category:'daily'}, {total:80,category:'food',items:[{total:10,category:'food'}]},
 {total:25000,category:'food',special:true},{total:-1000,category:'food',isIncome:true}
]}};
const budgetBefore=JSON.stringify(budgetInput),br=buildSharedBudgetReport(budgetInput);
assert.equal(br.status,'ready');assert.equal(br.ordinary,4680);assert.equal(br.special,25000);
assert.equal(br.totalBudget,4100);assert.equal(br.budgetedActual,3900);assert.equal(br.remaining,200);assert.equal(br.unbudgetedActual,780);assert.equal(br.exceeded,1);
assert.equal(br.categories[0].category,'food');assert.equal(br.categories[0].remaining,-400);
assert.equal(br.categories.find(x=>x.category==='dining').remaining,500);
assert.equal(br.categories.find(x=>x.category==='unclassified').actual,80);
assert.equal(br.categories.find(x=>x.category==='daily').budget,null);
assert.equal(br.categories.find(x=>x.category==='health').actual,0);
assert.equal(buildSharedBudgetReport({...budgetInput,month:f.prior}).status,'missing-budget');
assert.equal(buildSharedBudgetReport({...budgetInput,month:f.prior,data:{...budgetInput.data,_masterSnapshot:{budgets:{food:5000}}}}).totalBudget,5000);
assert.equal(buildSharedBudgetReport({...budgetInput,month:'2027-01'}).status,'future');
assert.equal(buildSharedBudgetReport({...budgetInput,loaded:false}).status,'loading');
assert.equal(buildSharedBudgetReport({...budgetInput,data:null}).status,'unavailable');
assert.equal(buildSharedBudgetReport({...budgetInput,master:{budgets:{food:-1}}}).status,'invalid-budget');
assert.equal(buildSharedBudgetReport({...budgetInput,master:{budgets:{food:0}}}).remaining,null);
assert.equal(buildSharedBudgetReport({...budgetInput,master:{budgets:{food:0}}}).unbudgetedActual,4680);
assert.equal(buildSharedBudgetReport({...budgetInput,data:{variableExpenses:[]}}).ordinary,0);
assert.equal(JSON.stringify(budgetInput),budgetBefore);
console.log('PASS: monthly budget scope, split items, deductions/refunds, excluded income and special expenses, unclassified, separate food/dining, past snapshot, future/missing/invalid records, no mutation');
'''
edit('ci/check-unified-report.mjs',lambda s:s+'\n'+tests)
def browser(s):
 s=once(s,"mode==='--yoy-only');","mode==='--yoy-only'||mode==='--budget-only');")
 s=once(s,"  reset();\n  if(mode==='--yoy-only'){","  reset();\n  if(mode==='--budget-only')records.set('tokuhara-master-v2',JSON.stringify({...fixture.master,budgets:{food:3000,other:10000,dining:0}}));\n  if(mode==='--yoy-only'){")
 s=once(s,"   if(mode==='--yoy-only'){","""   if(mode==='--budget-only'){
    await navigate(page,'共同費');
    await click(page,'💳 変動費');
    const panel=page.getByRole('region',{name:'共同変動費の予算・実績'});
    await panel.getByText('¥3,800',{exact:true}).first().waitFor({state:'visible'});
    await panel.getByText('¥13,000',{exact:true}).waitFor({state:'visible'});
    await panel.getByText('1件',{exact:true}).waitFor({state:'visible'});
    await panel.getByText('カテゴリ別の予算・実績（超過優先）',{exact:true}).click();
    await panel.getByText('超過 ¥800',{exact:true}).waitFor({state:'visible'});
    await navigate(page,'レポート');await click(page,'月次');
    await panel.getByText('¥13,000',{exact:true}).waitFor({state:'visible'});
    await monthSelect(page).selectOption(fixture.prior);
    await panel.getByText('当時の予算記録がないため実績のみ表示します。現在の予算は遡及適用しません。',{exact:true}).waitFor({state:'visible'});
    assert.equal(await panel.getByText('¥13,000',{exact:true}).count(),0);
    assert.equal(writes.length,0,'budget comparison must be read only');
    assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS: budget comparison, per-category excess and historical record limit, shared and report routes, read-only '+width);
    continue;
   }
   if(mode==='--yoy-only'){""")
 s=once(s,"console.log(mode==='--yoy-only'?","console.log(mode==='--budget-only'?'PASS: budget acceptance on mobile and desktop, synthetic data only':mode==='--yoy-only'?")
 return s
edit('ci/check-app-flow-browser.mjs',browser)
