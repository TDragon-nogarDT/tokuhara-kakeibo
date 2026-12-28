import sys
from pathlib import Path
root=Path(sys.argv[1])
def replace(p,old,new):
 s=p.read_text()
 assert s.count(old)==1,(p,old[:100],s.count(old))
 p.write_text(s.replace(old,new),encoding='utf-8')

p=root/'finance-core.mjs'
s=p.read_text()
anchor='// Comparable calendar-use-month annual totals.'
assert s.count(anchor)==1
s=s[:s.index(anchor)]+'''// Comparable calendar-use-month annual totals. Exclude incomplete months rather
// than filling with zero or applying today's fixed/recurring settings retroactively.
// All new amounts are projections of the existing monthly report; never persist them.
export function buildHouseholdYearOverview({year,currentMonth,records={},personalRecords={},master,recurringByMonth={}}={}) {
  const keys=['jointFixed','subscriptions','jointVariable','tocchanRecurring','tocchanVariable','saeRecurring','saeVariable','otherIncome','ordinaryVariable','specialVariable'];
  const zero=()=>Object.fromEntries(keys.map(k=>[k,0]));
  const out={months:[],covered:0,income:0,netSpending:0,net:0,breakdown:zero(),variableParts:[],balanceRate:null};
  if(!/^\\d{4}$/.test(year)||!reportMonthKey(currentMonth)||!master)return out;
  const validRows=rows=>Array.isArray(rows)&&rows.every(r=>r&&typeof r.total==='number'&&Number.isFinite(r.total));
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  const people=['tocchan','sae'],categories=new Map();
  const addCategory=(row,shared)=>{
    for(const part of expenseCategoryParts(row,{shared})){
      const key=JSON.stringify([part.category,part.subcategory||null]);
      const existing=categories.get(key)||{category:part.category,...(part.subcategory?{subcategory:part.subcategory}:{}),total:0};
      existing.total+=part.total;categories.set(key,existing);
    }
  };
  for(let i=1;i<=12;i++){
    const month=year+'-'+String(i).padStart(2,'0');
    if(month>currentMonth)break;
    const joint=records[month],personal=personalRecords[month]||{},live=month===currentMonth;
    const exclude=reason=>out.months.push({month,reason});
    const settings=live?master:joint?._masterSnapshot;
    const jointKnown=!!reportRows(joint)&&validRows(settings?.fixedExpenses)&&validRows(settings?.subscriptions)&&
      [...settings.fixedExpenses,...settings.subscriptions].every(r=>validRows([joint.fixedOverrides?.[r.id]||r]))&&
      joint.variableExpenses.every(r=>r.method==null||typeof r.method==='string');
    if(!jointKnown){exclude('共同費記録・固定費設定不足');continue;}
    const personalLoaded=people.every(p=>personal[p]&&validRows(personal[p].expenses)&&(live||validRows(personal[p]._recurringSnapshot)));
    if(!personalLoaded){exclude('個人費記録・定期費設定不足');continue;}
    // The caller supplies the same effective recurring rows as the monthly UI.
    // A genuinely empty historic snapshot is also known if the caller omitted its projection.
    const recurring=Object.fromEntries(people.map(p=>[p,recurringByMonth[month]?.[p]??(!live&&personal[p]._recurringSnapshot.length===0?[]:null)]));
    if(!people.every(p=>validRows(recurring[p]))){exclude('個人費の定期費設定不足');continue;}
    if(!people.every(p=>finite(personal[p].income)&&(personal[p].bonus==null||finite(personal[p].bonus)))){exclude('給与・賞与入力確認');continue;}
    const totals=calculateHouseholdTotals(master,joint,live);
    const summary=buildHouseholdReportSummary({totals,personalData:personal,recurringByPerson:recurring,jointKnown,personalLoaded});
    if(!summary.complete){exclude('給与入力確認');continue;}
    const b=zero();
    b.jointFixed=totals.fixed.total;b.subscriptions=totals.subs.total;
    const consume=(rows,key,shared,variable)=>{
      for(const r of rows){
        if(r.isIncome){b.otherIncome-=r.total;continue;}
        b[key]+=r.total;
        if(variable){b[r.special?'specialVariable':'ordinaryVariable']+=r.total;}
      }
    };
    consume(joint.variableExpenses,'jointVariable',true,true);
    for(const p of people){
      consume(personal[p].expenses,p+'Variable',false,true);
      consume(recurring[p],p+'Recurring',false,false);
    }
    const reconstructed=b.jointFixed+b.subscriptions+b.jointVariable+b.tocchanRecurring+b.tocchanVariable+b.saeRecurring+b.saeVariable-b.otherIncome;
    if(![summary.income,summary.netSpending,summary.net,...Object.values(b)].every(finite)||Math.abs(reconstructed-summary.netSpending)>1e-7){exclude('金額の照合が必要');continue;}
    // Income receipts are excluded from category spending, signed refunds retained.
    for(const r of joint.variableExpenses)if(!r.isIncome)addCategory(r,true);
    for(const p of people)for(const r of personal[p].expenses)if(!r.isIncome)addCategory(r,false);
    out.months.push({month,income:summary.income,netSpending:summary.netSpending,net:summary.net});
    out.covered++;out.income+=summary.income;out.netSpending+=summary.netSpending;out.net+=summary.net;
    for(const k of keys)out.breakdown[k]+=b[k];
  }
  out.variableParts=[...categories.values()];
  out.balanceRate=out.covered&&out.income>0?out.net/out.income:null;
  return out;
}
'''
p.write_text(s)
p=root/'index.html'
s=p.read_text()
a=s.index(' const item=(label,value,color)=>',s.index('function TkAnnualFamilyReport('))
b=s.index('\nfunction TkCategoryAnalysis(',a)
assert s[a:b].count('月別収支・対象外の理由')==1
s=s[:a]+''' const ready=!pending&&q.covered>0,b=q.breakdown;
 const item=(label,value,color,formatted=false)=>u.jsxs("div",{style:{..._e({padding:12,borderRadius:12}),minWidth:0},children:[u.jsx("div",{style:{color:h.t2,fontSize:11,marginBottom:4},children:label}),u.jsx("div",{style:{color,fontSize:18,fontWeight:800,overflowWrap:"anywhere"},children:ready&&value!==null?(formatted?value:se(value)):"—"})]},label);
 const line=(label,value,color=h.t1)=>u.jsxs("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:8,padding:"6px 0",fontSize:12,borderBottom:`1px solid ${h.glassBorder}`},children:[u.jsx("span",{style:{color:h.t2},children:label}),u.jsx("strong",{style:{color,overflowWrap:"anywhere",textAlign:"right"},children:se(value)})]},label);
 const max=Math.max(1,...q.months.filter(m=>!m.reason).flatMap(m=>[m.income,m.netSpending]));
 const bar=(label,v,color)=>u.jsxs("div",{style:{display:"grid",gridTemplateColumns:"42px minmax(0,1fr) minmax(74px,auto)",gap:5,alignItems:"center",fontSize:11},children:[u.jsx("span",{children:label}),u.jsx("div",{style:{height:7,background:h.glassBorder,borderRadius:4},children:u.jsx("div",{style:{height:"100%",width:Math.min(100,Math.max(0,v/max*100))+"%",background:color,borderRadius:4}})}),u.jsx("span",{style:{textAlign:"right",fontWeight:700,overflowWrap:"anywhere"},children:se(v)})]},label);
 return u.jsxs("section",{style:{..._e({padding:14,borderRadius:16,marginBottom:14})},children:[
 u.jsx("div",{style:{fontSize:15,fontWeight:800,marginBottom:9,color:h.t1},children:year+"年 家族全体の収支"}),
 u.jsx("div",{style:{fontSize:12,color:h.t2,marginBottom:9},children:pending?"記録を取得中…":`比較可能 ${q.covered} / ${q.months.length} ヶ月（未来月を除く）`}),
 u.jsx("div",{style:{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:8},children:[item("手取り収入",q.income,h.t1),item("支出純額",q.netSpending,h.expense),item("収支（貯蓄振替前）",q.net,q.net>=0?h.success:h.danger),item("収支差額率",q.balanceRate===null?null:(q.balanceRate*100).toFixed(1)+"%",q.net>=0?h.success:h.danger,true)]}),
 u.jsx("p",{style:{fontSize:11,color:h.t2,lineHeight:1.6},children:"比較可能な月だけの合計です。当月は途中経過、将来月は含みません。給与・賞与は家計の対象月基準（年収管理の支給年とは別）。収支差額率は手取り収入に対する収支差額で、実際の貯蓄率ではありません。"}),
 !pending&&q.covered===0&&u.jsx("p",{style:{color:h.warning,fontSize:12},children:"収支を比較できる月がありません。月別収支・対象外の理由をご確認ください。"}),
 !pending&&state.errors>0&&u.jsx("p",{style:{fontSize:11,color:h.warning},children:`個人記録の取得エラー ${state.errors}件。未取得は0円扱いしません。`}),
 ready&&u.jsxs("div",{style:{marginTop:16},children:[
 u.jsx("div",{style:{fontSize:13,fontWeight:800,marginBottom:6},children:"支出の内訳（対象月のみ）"}),
 line("共同固定費",b.jointFixed),line("共同サブスク",b.subscriptions),line("共同変動費",b.jointVariable),
 line("とっくん・定期費",b.tocchanRecurring),line("とっくん・変動費",b.tocchanVariable),
 line("さえさん・定期費",b.saeRecurring),line("さえさん・変動費",b.saeVariable),
 line("その他収入（支出から控除）",-b.otherIncome,h.success),line("支出純額 合計",q.netSpending,h.expense),
 u.jsx("p",{style:{fontSize:11,color:h.t2,lineHeight:1.6},children:"固定費・定期費は設定額（共同費は上書き額を反映）。共同口座への振替と共同貯蓄設定を重複計上しません。資産形成等として登録された変動費は既存の収支計算どおり含みます。"}),
 u.jsx("div",{style:{fontSize:13,fontWeight:800,marginTop:12},children:"変動費の分析"}),
 line("通常変動費（収入除外）",b.ordinaryVariable),line("特別変動費（収入除外）",b.specialVariable),
 u.jsx(TkCategoryAnalysis,{rows:q.variableParts,shared:false,title:"家族の品目別分類（対象月の変動費）"})
 ]}),
 !pending&&u.jsxs("details",{children:[u.jsx("summary",{style:{cursor:"pointer",fontWeight:700,fontSize:12,color:h.t1},children:"月別収支・対象外の理由"}),u.jsx("div",{style:{marginTop:8},children:q.months.map(m=>u.jsxs("div",{style:{borderTop:`1px solid ${h.glassBorder}`,padding:"9px 0",fontSize:12},children:[u.jsx("div",{style:{fontWeight:700,color:h.t1},children:m.month+(m.month===current?"（当月・途中）":"")}),m.reason?u.jsx("div",{style:{color:h.warning,marginTop:3},children:m.reason}):u.jsxs("div",{style:{display:"grid",gap:5,marginTop:4},children:[bar("収入",m.income,h.success),bar("支出",m.netSpending,h.expense),u.jsx("div",{style:{textAlign:"right",fontWeight:700,color:m.net>=0?h.success:h.danger},children:"収支 "+se(m.net)})]})]},m.month))})]})
 ]});
}
''' +s[b:]
# guard: current source version changes only at release preparation
assert s.count('window.APP_VERSION==="v2026.12.27.CATEGORY-AI-RC16"')==1
s=s.replace('window.APP_VERSION==="v2026.12.27.CATEGORY-AI-RC16"','window.APP_VERSION==="v2026.12.28.ANNUAL-ANALYSIS-RC17"')
# Do not mislabel stale cached fallback as verified personal record.
assert s.count('const value=await Dt("personal_"+month+"_"+person,true);return [person,value?JSON.parse(value.value):null];')==1
s=s.replace('const value=await Dt("personal_"+month+"_"+person,true);return [person,value?JSON.parse(value.value):null];','const value=await Dt("personal_"+month+"_"+person,true);if(value?.offline)throw Error("offline");return [person,value?JSON.parse(value.value):null];')
p.write_text(s)
for name in ['check-guarded-app-browser.mjs','check-release-monthly-ledger-browser.mjs','check-release-annual-ledger-browser.mjs']:
 p=root/'ci/payroll-import'/name
 replace(p,'|CATEGORY-AI-RC16)', '|CATEGORY-AI-RC16|ANNUAL-ANALYSIS-RC17)')
# Add numeric and coverage tests to existing release gate.
p=root/'ci/check-unified-report.mjs'
with p.open('a') as f:f.write('''
assert.equal(annual.balanceRate,214700/230000);
assert.deepEqual(annual.breakdown,{jointFixed:10000,subscriptions:0,jointVariable:3800,tocchanRecurring:1000,tocchanVariable:500,saeRecurring:0,saeVariable:0,otherIncome:0,ordinaryVariable:4300,specialVariable:0});
assert.equal(annual.variableParts.reduce((sum,p)=>sum+p.total,0),4300);
const mix=structuredClone(annualInput);
mix.records[f.month].variableExpenses.push(
 {total:500,category:'food',special:true,items:[{total:300,category:'food',subcategory:'snack'},{total:200,category:'dining'}]},
 {total:-100,category:'food'}, {total:-1000,isIncome:true,category:'gift'},
 {total:80,category:'food',items:[{total:10,category:'food'}]});
mix.personalRecords[f.month].tocchan.expenses.push({total:-250,isIncome:true,category:'gift'},{total:200,category:'entertainment',special:true});
const frozen=JSON.stringify(mix),a=buildHouseholdYearOverview(mix);
assert.equal(a.netSpending,14730);
assert.equal(a.breakdown.otherIncome,1250);
assert.equal(a.breakdown.specialVariable,700);
assert.equal(a.breakdown.ordinaryVariable,4280);
assert.equal(a.variableParts.reduce((sum,p)=>sum+p.total,0),4980);
assert.equal(a.variableParts.find(p=>p.category==='unclassified').total,80);
assert(!a.variableParts.some(p=>p.category==='gift'));
assert.equal(a.balanceRate,a.net/a.income);
assert.equal(JSON.stringify(mix),frozen);
const bad=structuredClone(annualInput);bad.personalRecords[f.month].sae.expenses=[{total:'100'}];
assert.equal(buildHouseholdYearOverview(bad).covered,0);
const missing=structuredClone(annualInput);delete missing.recurringByMonth[f.month].sae;
assert.equal(buildHouseholdYearOverview(missing).covered,0);
const invalid=structuredClone(annualInput);invalid.records[f.month].fixedOverrides={'test-fixed':{total:'500'}};
assert.equal(buildHouseholdYearOverview(invalid).covered,0);
console.log('PASS: annual expense reconciliation, positive/negative rows, separate other income, fixed and recurring costs, category integrity, missing/corrupt records, balance rate and immutable inputs');
''')
p=root/'ci/check-app-flow-browser.mjs'
replace(p,"await visible(page,'比較可能 1 / 12 ヶ月');await visible(page,'¥214,700',true);","await visible(page,'比較可能 1 / 12 ヶ月');await visible(page,'¥214,700',true);await visible(page,'収支差額率');await visible(page,'支出の内訳（対象月のみ）');await visible(page,'家族の品目別分類（対象月の変動費）');await visible(page,'93.3%',true);")
# Existing whole-app synthetic write tests need a writable production-like adapter.
# Keep them intact; run an additional explicit read-only acceptance path on staging.
p=root/'ci/check-app-flow-browser.mjs'
replace(p,"const [root='.',driver,chrome]=process.argv.slice(2);","const [root='.',driver,chrome,mode]=process.argv.slice(2);\nassert(mode===undefined||mode==='--annual-only');")
replace(p,"   const alertButton=page.getByRole('button',{name:'OneDrive設定を開く',exact:true});",'''   if(mode==='--annual-only'){
    await navigate(page,'レポート');await click(page,'年間');
    await visible(page,'2026年 家族全体の収支');await visible(page,'比較可能 1 / 12 ヶ月');
    await visible(page,'¥214,700',true);await visible(page,'93.3%',true);
    await visible(page,'支出の内訳（対象月のみ）');await visible(page,'家族の品目別分類（対象月の変動費）');
    await visible(page,'共同固定費',true);await visible(page,'¥3,800',true);
    await page.locator('summary').filter({hasText:'月別収支・対象外の理由'}).click();
    await visible(page,'2026-12（当月・途中）');await visible(page,'共同費記録・固定費設定不足');
    await click(page,'月次');await visible(page,'家族全体の収支');
    assert.equal(writes.length,0,'annual report must be read only');
    assert.deepEqual(rejected,[],'unexpected annual synthetic HTTP operation');
    assert.deepEqual(errors,[],'annual browser errors');assert.deepEqual(blocked,[],'unexpected annual external requests');
    console.log('PASS: annual income/spending/balance-rate, category and monthly coverage, read-only browser '+width);
    continue;
   }
   const alertButton=page.getByRole('button',{name:'OneDrive設定を開く',exact:true});''')
replace(p," console.log('PASS: whole app acceptance on mobile and desktop, synthetic data only');"," console.log(mode==='--annual-only'?'PASS: annual report acceptance on mobile and desktop, synthetic data only':'PASS: whole app acceptance on mobile and desktop, synthetic data only');")
