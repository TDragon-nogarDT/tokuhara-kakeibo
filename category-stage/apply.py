from pathlib import Path
import sys
root=Path(sys.argv[1])
def once(s,a,b):
 assert s.count(a)==1,(a[:120],s.count(a))
 return s.replace(a,b)
p=root/'finance-core.mjs'; s=p.read_text()
position='export function sumAmounts(entries = [], mapper = (entry) => entry) {'
s=once(s,position,'''// Category-only projection. Never modify a receipt or the settlement ledger.
const categoryIds=new Set(["food","dining","daily","transport","clothing","entertainment","travel","health","education","gift","furniture","other","invest","insurance","business","unclassified","beauty","housing","utilities","communication","tax"]);
export const expenseCategoryId=id=>categoryIds.has(id)?id:"unclassified";
export function expenseCategoryParts(row,{shared=true}={}){
  if(!row||typeof row.total!=="number"||!Number.isFinite(row.total))return [];
  const finite=n=>typeof n==="number"&&Number.isFinite(n);
  const same=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<1e-7;
  const shareKeys=shared?["tocchan","sae"].filter(k=>row[k]!=null):[];
  const keys=["total",...shareKeys];
  const part=(source,category)=>({category,total:source.total,tocchan:shared&&finite(source.tocchan)?source.tocchan:0,sae:shared&&finite(source.sae)?source.sae:0});
  const hasItems=Array.isArray(row.items)&&row.items.length>0;
  if(!hasItems||row.isIncome)return [part(row,expenseCategoryId(row.category))];
  const valid=row.items.every(item=>item&&keys.every(k=>finite(item[k])))&&keys.every(k=>same(row.items.reduce((n,item)=>n+item[k],0),row[k]));
  // Do not guess which category owns a difference or missing historical amounts.
  // Keep the full recorded receipt amount (and shares) in unclassified instead.
  if(!valid)return [part(row,"unclassified")];
  return row.items.map(item=>part(item,expenseCategoryId(item.category)));
}
''' + position)
a='''  const catTotals = {};
  variableExpenses.forEach((item) => {
    const category = item.category || "other";
    catTotals[category] ||= { total: 0, tocchan: 0, sae: 0 };
    catTotals[category].total += item.total || 0;
    catTotals[category].tocchan += item.tocchan || 0;
    catTotals[category].sae += item.sae || 0;
  });'''
b='''  const catTotals = Object.create(null);
  for (const item of variableExpenses) for (const part of expenseCategoryParts(item)) {
    const category = part.category;
    catTotals[category] ||= { total: 0, tocchan: 0, sae: 0 };
    catTotals[category].total += part.total;
    catTotals[category].tocchan += part.tocchan;
    catTotals[category].sae += part.sae;
  }'''
s=once(s,a,b)
s=once(s,"for(const row of rows){const cat=typeof row.category==='string'&&row.category?row.category:'other';result.catTotals[cat]=(result.catTotals[cat]||0)+row.total;}","for(const row of rows)for(const part of expenseCategoryParts(row)){const cat=part.category;result.catTotals[cat]=(result.catTotals[cat]||0)+part.total;}")
s=once(s,"||scope==='category'&&r.category!==category","")
s=once(s,"      rows.push({name:typeof r.name==='string'&&r.name?r.name:'名称なし',date:r.date,total:r.total,category:labels.has(r.category)?r.category:null});",'''      const parts=expenseCategoryParts(r);
      const selected=scope==='category'?parts.filter(p=>p.category===category):parts;
      if(scope==='category'&&!selected.length)continue;
      // Count receipts, not individual items. Only category sum uses allocated item amounts.
      rows.push({name:typeof r.name==='string'&&r.name?r.name:'名称なし',date:r.date,total:scope==='category'?reportSum(selected):r.total,category:labels.has(r.category)?r.category:null,parts});''')
s=once(s,"if(kind==='categories')for(const row of rows){const key=row.category;breakdown.set(key,(breakdown.get(key)||0)+row.total);}","if(kind==='categories')for(const row of rows)for(const part of row.parts){const key=labels.has(part.category)?part.category:null;breakdown.set(key,(breakdown.get(key)||0)+part.total);}")
# keep top response shape stable
s=once(s,".slice(0,5):[]};",".slice(0,5).map(({parts,...row})=>row):[]};")
p.write_text(s)
p=root/'index.html'; s=p.read_text()
s=once(s,'buildHouseholdYearOverview } from "./finance-core.mjs"','buildHouseholdYearOverview, expenseCategoryParts } from "./finance-core.mjs"')
# Preserve the existing budget master and selection; include omitted categories in report list.
s=once(s,'Mm={...No,invest:', 'reportCategories=[...vr,{id:"unclassified",label:"未分類・内訳未確定",icon:"❔",color:"#94A3B8"}],Mm={...No,invest:')
s=once(s,'pt=(t,e=[])=>[...hn,...e||[]].find(n=>n.id===t)||hn[hn.length-1]', 'pt=(t,e=[])=>[...reportCategories,...e||[]].find(n=>n.id===t)||reportCategories[reportCategories.length-1]')
# Reference existing ID list for budgets only; reports must not hide additional categories.
assert s.count('hn.map(')==4
s=s.replace('hn.map(','reportCategories.map(')
s=once(s,'hn.filter(O=>{var $,z;return((z=($=m.t.catTotals)', 'reportCategories.filter(O=>{var $,z;return((z=($=m.t.catTotals)')
s=once(s,'categories:hn,master,selectedMonth','categories:reportCategories,master,selectedMonth')
s=once(s,'const ur=hn.find(sl=>xu(sl.id)===tt)','const ur=reportCategories.find(sl=>xu(sl.id)===tt)')
s=once(s,'vg.forEach(tt=>{const nt=xu(tt.category),ur=tt.special?sg:rg;ur[nt]=(ur[nt]||0)+(Number(tt.total)||0)})','vg.forEach(tt=>{for(const part of expenseCategoryParts(tt)){const nt=xu(part.category),ur=tt.special?sg:rg;ur[nt]=(ur[nt]||0)+part.total}})')
s=once(s,'vg.filter(tt=>tt.special).map(tt=>({カテゴリ:xu(tt.category),合計:Math.round(Number(tt.total)||0)}))','vg.filter(tt=>tt.special).flatMap(tt=>expenseCategoryParts(tt).map(part=>({カテゴリ:xu(part.category),合計:Math.round(part.total)})))')
s=once(s,'vg.forEach(tt=>{const nt=xu(tt.category);sa[nt]||(sa[nt]={とっくん:0,さえさん:0,合計:0}),sa[nt].とっくん+=Number(tt.tocchan)||0,sa[nt].さえさん+=Number(tt.sae)||0,sa[nt].合計+=Number(tt.total)||0})','vg.forEach(tt=>{for(const part of expenseCategoryParts(tt)){const nt=xu(part.category);sa[nt]||(sa[nt]={とっくん:0,さえさん:0,合計:0}),sa[nt].とっくん+=part.tocchan,sa[nt].さえさん+=part.sae,sa[nt].合計+=part.total}})')
s=once(s,'O.forEach(X=>{const ee=xu(X.category);$[ee]=($[ee]||0)+Number(X.tocchan||0),z[ee]=(z[ee]||0)+Number(X.sae||0)})','O.forEach(X=>{for(const part of expenseCategoryParts(X)){const ee=xu(part.category);$[ee]=($[ee]||0)+part.tocchan,z[ee]=(z[ee]||0)+part.sae}})')
s=once(s,'z.forEach(q=>{const U=pt(q.category,vr);le[U.id]=(le[U.id]||0)+Number(q.total||0)})','z.forEach(q=>{for(const part of expenseCategoryParts(q,{shared:false})){const U=pt(part.category,vr);le[U.id]=(le[U.id]||0)+part.total}})')
s=once(s,'g&&j.category!==g','g&&!expenseCategoryParts(j).some(part=>part.category===g)')
s=once(s,'k=[...new Set(t.map(j=>j.category).filter(Boolean))]','k=[...new Set(t.flatMap(j=>expenseCategoryParts(j).map(part=>part.category)))]')
# Preserve budget scope, but make the overall actual shown alongside old budget scope explicit.
# Budget calculation remains item-level and excludes IDs without existing budget scope as before.
s=once(s,'children:"カテゴリ別支出"','children:"カテゴリ別支出（品目別）"')
# Version updates include version checks; import map/hash regenerated by existing tooling below.
old="v2026.12.26.PAYROLL-PDF-RC14"; new="v2026.12.27.PAYROLL-PDF-RC15"
# Leave APP_VERSION and SW version unchanged until prepare-release-shell.
s=s.replace(old,new).replace('window.APP_VERSION="'+new+'"','window.APP_VERSION="'+old+'"')
p.write_text(s)
# Tests isolated view fixture now uses reportCategories.
p=root/'ci/check-finance.mjs'; s=p.read_text()
s=once(s,'hn:qcategories,queryHouseholdReport','hn:qcategories,reportCategories:qcategories,queryHouseholdReport')
p.write_text(s)
# Existing CSP includes a pinned external loader hash in addition to five inline scripts.
p=root/'ci/prepare-release-shell.mjs';s=p.read_text()
s=once(s,".length===hashes.length,'Unexpected CSP script hashes'",".length===hashes.length+1&&directive[0].includes(\"'sha256-chrIRsLxxPsXjLQNBqWzzh1alNAhgTF1FA8GlRaGVNQ='\") ,'Unexpected CSP script hashes'")
p.write_text(s)
p=root/'ci/check-auth.mjs';s=p.read_text()
s=s.replace('spList=vg.filter(tt=>tt.special).map(','spList=vg.filter(tt=>tt.special).flatMap(')
s=once(s,'const anonymized=vm.runInNewContext(expression,','const {expenseCategoryParts}=await import(new URL("../finance-core.mjs",import.meta.url));\nconst anonymized=vm.runInNewContext(expression,')
s=once(s,"xu:k=>k});\nassert.deepEqual(JSON.parse(JSON.stringify(anonymized))","xu:k=>k,expenseCategoryParts});\nassert.deepEqual(JSON.parse(JSON.stringify(anonymized))")
p.write_text(s)

p=root/"ci/check-finance.mjs";p.write_text(p.read_text()+"\n// Mixed receipts: category splits are read-only and preserve the ledger total and shares.\nconst {expenseCategoryParts}=await load('finance-core.mjs');\nconst mixed={id:'mixed',date:'2026-12-02',category:'food',name:'架空店舗',total:1000,tocchan:400,sae:600,items:[\n {category:'food',total:350,tocchan:100,sae:250},\n {category:'daily',total:700,tocchan:300,sae:400},\n {category:'food',total:-50,tocchan:0,sae:-50}]};\nconst insurance={id:'insurance',date:mixed.date,total:1000,tocchan:500,sae:500,category:'insurance'};\nconst bad={...mixed,id:'bad',total:1100,tocchan:500,items:mixed.items};\nconst unknown={id:'old',date:mixed.date,total:100,tocchan:50,sae:50,category:'__proto__'};\nconst mixedMonth={variableExpenses:[mixed,insurance,bad,unknown]};\nconst saved=JSON.stringify(mixedMonth);\nconst parts=expenseCategoryParts(mixed);\nassert.equal(parts.length,3);\nconst mixedTotals=calculateHouseholdTotals(master,mixedMonth);\nassert.deepEqual(mixedTotals.catTotals.food,{total:300,tocchan:100,sae:200});\nassert.deepEqual(mixedTotals.catTotals.daily,{total:700,tocchan:300,sae:400});\nassert.deepEqual(mixedTotals.catTotals.insurance,{total:1000,tocchan:500,sae:500});\nassert.deepEqual(mixedTotals.catTotals.unclassified,{total:1200,tocchan:550,sae:650});\nfor(const k of ['total','tocchan','sae'])assert.equal(Object.values(mixedTotals.catTotals).reduce((n,r)=>n+r[k],0),mixedTotals.variable[k]);\nconst catRecords={'2026-12':mixedMonth};\nconst catAnnual=buildSharedYearReport({year:'2026',currentMonth:'2026-12',records:catRecords,master});\nassert.equal(catAnnual.catTotals.food,300);assert.equal(catAnnual.catTotals.daily,700);assert.equal(catAnnual.catTotals.insurance,1000);assert.equal(catAnnual.catTotals.unclassified,1200);\nassert.equal(Object.values(catAnnual.catTotals).reduce((a,b)=>a+b,0),catAnnual.variableSum);\nconst catAsk=question=>queryHouseholdReport({question,currentMonth:'2026-12',records:catRecords,categories:[...qcategories,{id:'insurance',label:'保険料'},{id:'unclassified',label:'未分類・内訳未確定'}],master});\nassert.equal(catAsk('今月の日用品の合計').total,700);\nassert.equal(catAsk('今月の食費の件数').count,1);\nassert.equal(catAsk('今月の保険料の合計').total,1000);\nassert.equal(catAsk('今月のカテゴリ別合計').total,3200);\nassert.equal(catAsk('今月のカテゴリ別合計').breakdown.reduce((n,r)=>n+r.total,0),3200);\nassert.equal(catAsk('今月の共同変動費の件数').count,4);\nassert.equal(catAsk('今月の高額支出').top[0].total,1100);\nassert.equal(JSON.stringify(mixedMonth),saved);\nassert.equal(expenseCategoryParts({...mixed,items:[{category:'food',total:1000}]})[0].category,'unclassified');\nassert.equal(expenseCategoryParts({...mixed,items:[{category:'food',total:1000}]},{shared:false})[0].category,'food');\nassert.equal(expenseCategoryParts({...mixed,items:[{category:'food',total:1000,tocchan:500,sae:500}]})[0].category,'unclassified');\nassert.deepEqual(expenseCategoryParts({category:'other',total:0}),[{category:'other',total:0,tocchan:0,sae:0}]);\nassert.equal(expenseCategoryParts({category:'gift',total:-100,isIncome:true,items:[{category:'food',total:-100}]} )[0].category,'gift');\nconsole.log('PASS: mixed receipt categories, joint/personal shares, negative amounts, malformed/unknown history, annual/query totals, receipt counts and no mutation');\n")
