from pathlib import Path
import sys,json,re
root=Path(sys.argv[1])
def once(s,a,b):
 assert s.count(a)==1,(a[:120],s.count(a));return s.replace(a,b)
def js(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
p=root/'index.html';s=p.read_text()
# Legacy IDs (including dining) stay in budgets and existing records. New titles apply on display.
updates={'daily':'日用品・生活サービス','clothing':'衣服・服飾','entertainment':'趣味・娯楽','travel':'宿泊・旅行','education':'教育・自己啓発','gift':'交際・贈答・寄付','furniture':'家具・家電・機器','insurance':'保険・金融サービス','business':'仕事・副業'}
start=s.index('const hn=[');end=s.index(';let _tkIcMode=',start)
oldcat=s[start:end]
for k,v in updates.items():
 oldcat,n=re.subn(r'(id:"'+k+r'",label:")[^"]+(")',lambda m:m[1]+v+m[2],oldcat);assert n==1,k
oldcat=once(oldcat,'id:"dining",label:"外食"','id:"dining",label:"外食・中食（食費）"')
newCats=[{'id':'beauty','label':'美容','icon':'💄','color':'#EC4899'},{'id':'housing','label':'住居','icon':'🏡','color':'#64748B'},{'id':'utilities','label':'水道・光熱','icon':'💡','color':'#D97706'},{'id':'communication','label':'通信・デジタルサービス','icon':'📱','color':'#2563EB'},{'id':'tax','label':'税金・社会保険','icon':'🧾','color':'#64748B'}]
oldcat=once(oldcat,'}],reportCategories=[...vr,', '},...'+js(newCats)+'],reportCategories=[...vr,')
# Move new ordinary entries into relevant order on the entry screen; leave legacy budget order untouched.
# IDs are stable; subcategory labels may be edited without rewriting stored records.
sub={
'food':{'ingredients':'食材・調味料','snacks':'菓子・間食','drinks':'飲料','alcohol':'酒類'},
'dining':{'prepared':'弁当・惣菜','restaurant':'外食','cafe':'カフェ'},
'daily':{'cleaning':'掃除・洗濯用品','hygiene':'衛生用品','bath':'入浴・洗面用品','kitchen':'台所消耗品','goods':'生活雑貨','services':'配送・生活サービス'},
'clothing':{'clothes':'洋服','shoes':'靴','bags':'バッグ','accessories':'アクセサリー','underwear':'下着','laundry':'クリーニング'},
'beauty':{'salon':'理美容室','makeup':'化粧品','skincare':'スキンケア','hair':'整髪料','nail':'ネイル・エステ'},
'health':{'hospital':'診療・検査','dental':'歯科','drugs':'医薬品','vision':'眼科・眼鏡','healthcare':'健康管理用品'},
'transport':{'rail':'電車・バス','taxi':'タクシー','fuel':'ガソリン','parking':'駐車・駐輪','toll':'高速道路','car':'車両・整備','bicycle':'自転車'},
'housing':{'rent':'家賃・管理費','repair':'住宅修繕','moving':'引越し','housingfees':'住宅関連費'},
'utilities':{'electricity':'電気','gas':'ガス','water':'水道','otherutility':'その他光熱費'},
'communication':{'mobile':'携帯電話','internet':'インターネット','software':'ソフトウェア・クラウド','postage':'郵便・通信'},
'furniture':{'furniture':'家具','appliances':'家電','computer':'PC・周辺機器','phone':'スマホ・機器','maintenance':'修理・付属品'},
'entertainment':{'toys':'玩具・キャラクターグッズ','games':'ゲーム・アミューズメント','media':'映画・音楽・動画','books':'書籍・漫画','sports':'スポーツ・フィットネス','leisure':'レジャー','hobby':'趣味用品'},
'travel':{'hotel':'宿泊','package':'旅行パック','travelservice':'旅行関連サービス'},
'education':{'books':'教材・参考書','courses':'講座・セミナー','qualification':'資格取得','school':'学費・習い事'},
'gift':{'gifts':'プレゼント','ceremony':'冠婚葬祭','social':'交際費','donation':'寄付'},
'insurance':{'life':'生命・医療保険','car':'自動車保険','home':'火災・地震保険','fees':'金融手数料','otherinsurance':'その他保険'},
'invest':{'fund':'投資信託・NISA','stock':'株式','pension':'iDeCo','otherinvest':'その他資産形成'},
'tax':{'tax':'税金','socialinsurance':'社会保険料'},
'business':{'supplies':'仕事道具・資料','travel':'業務交通費','training':'業務研修','otherbusiness':'その他仕事・副業費'},
}
order=['food','daily','clothing','beauty','health','transport','housing','utilities','communication','furniture','entertainment','travel','education','gift','insurance','other','invest','tax','business','unclassified']
# Replace descriptions that overlapped old categories, including concise guidance on travel.
desc={k:'・'.join(v.values()) for k,v in sub.items()}
desc['food']='食品・間食・飲料・外食・カフェ（購入先でなく品目で選択）'
desc['travel']='宿泊・旅行パック・旅行関連サービス。旅行中の食事や交通は通常分類へ。'
desc['other']='他の分類に該当しないと判断した支出'
desc['unclassified']='まだ分類していない支出、または内訳が確定していない旧明細'
oldcat += ',tkCategorySubs='+js(sub)+',tkCategoryOrder='+js(order)+',tkFormCategories=tkCategoryOrder.map(id=>reportCategories.find(c=>c.id===id)),tkCategoryMajor=id=>id==="dining"?"food":id,tkSubOptions=id=>id==="food"||id==="dining"?[...Object.entries(tkCategorySubs.food).map(([id,label])=>({id,label,category:"food"})),...Object.entries(tkCategorySubs.dining).map(([id,label])=>({id,label,category:"dining"}))]:Object.entries(tkCategorySubs[id]||{}).map(([sid,label])=>({id:sid,label,category:id})),tkCategoryHelp='+js(desc)
s=s[:start]+oldcat+s[end:]
# Centralized UI options. A saved unknown category remains intact until explicitly changed.
layoutStart=s.index('function tkExpenseFormLayout(');layoutEnd=s.index('\nfunction ',layoutStart+10);x=s[layoutStart:layoutEnd]
a=x.index('const catBtns=');b=x.index('\n',a)
x=x[:a]+'''const catBtns=it2=>{const major=tkCategoryMajor(it2.cat),options=tkSubOptions(it2.cat);return u.jsxs(A.Fragment,{children:[
u.jsx("div",{style:{display:"flex",flexWrap:"wrap",gap:3,marginBottom:4},children:tkFormCategories.map(ca=>u.jsx("button",{type:"button",onClick:()=>{if(major!==ca.id)upd(it2.id,{cat:ca.id,sub:""})},"aria-pressed":major===ca.id,style:{padding:"2px 6px",fontSize:9,borderRadius:6,cursor:"pointer",background:major===ca.id?`${ca.color}33`:h.inputBg,border:`1px solid ${major===ca.id?ca.color:h.glassBorder}`,color:major===ca.id?ca.color:h.t3,fontWeight:major===ca.id?700:400},children:ca.icon+" "+ca.label},ca.id))}),
options.length>0&&u.jsxs("label",{style:{display:"block",fontSize:11,color:h.t2,margin:"6px 0"},children:["詳細分類（任意）",u.jsxs("select",{"aria-label":"詳細分類",value:options.some(o=>o.id===it2.sub&&o.category===it2.cat)?it2.cat+":"+it2.sub:"",onChange:e=>{const selected=options.find(o=>o.category+":"+o.id===e.target.value);upd(it2.id,selected?{cat:selected.category,sub:selected.id}:{sub:""})},style:{width:"100%",minHeight:42,marginTop:3,background:h.inputBg,color:h.t1,border:`1px solid ${h.glassBorder}`,borderRadius:8,padding:"6px 8px"},children:[u.jsx("option",{value:"",children:it2.cat==="dining"?"未設定（外食・中食）":"未設定"}),...options.map(o=>u.jsx("option",{value:o.category+":"+o.id,children:o.label},o.category+":"+o.id))]})]}),
u.jsx("div",{style:{fontSize:9,color:h.t3,marginBottom:4,paddingLeft:2},children:tkCategoryHelp[major]||"旧分類：必要な場合のみ選び直してください"})
]})};'''+x[b:]
# bulk category control uses same majors, and never leaves stale subcategories.
x=once(x,'children:vr.map(ca=>u.jsx("button",{onClick:()=>bulkCat(ca.id)','children:tkFormCategories.map(ca=>u.jsx("button",{onClick:()=>bulkCat(ca.id)')
s=s[:layoutStart]+x+s[layoutEnd:]
for a,b in [('function Ede(','// Common presentation'),('function cN(','const TkMonthlyIncomeEditor=')]:
 i=s.index(a);j=s.index(b,i);x=s[i:j]
 x=once(x,'cat:it.category||"other",','cat:it.category||"unclassified",sub:it.subcategory||"",')
 x=once(x,'cat:propItem.category||"other",','cat:propItem.category||"unclassified",sub:propItem.subcategory||"",')
 x=once(x,'cat:"other",','cat:"unclassified",')
 # New item should not silently inherit the previous item's detailed or major category.
 x=once(x,'cat:pr[0]?.cat||"other",','cat:"unclassified",')
 x=once(x,'pr.map(row=>({...row,cat}))','pr.map(row=>({...row,cat,sub:""}))')
 assert x.count('category:row.cat||"other",')==2
 x=x.replace('category:row.cat||"other",','category:row.cat||"unclassified",...(row.sub?{subcategory:row.sub}:{}),')
 x=x.replace('category:row.cat||"gift",','category:row.cat||"gift",...(row.sub?{subcategory:row.sub}:{}),')
 # preserve legacy root category for compatibility, actual classification read from children
 x=x.replace('valid[0].cat||"other"','valid[0].cat||"unclassified"')
 x=once(x,'{...row,cat:catMap[ix+1]}','{...row,cat:catMap[ix+1],sub:""}')
 x=once(x,'const catIds=vr.map(ca=>ca.id).join("/")','const catIds=reportCategories.map(ca=>ca.id+"="+ca.label).join("、")')
 x=once(x,'vr.map(ca=>ca.id));if(Object.keys(catMap)','reportCategories.map(ca=>ca.id));if(Object.keys(catMap)')
 # Item-specific categories when OCR supplies them; no guessed subcategory. Root fallback remains compatible.
 x=once(x,'cat:pd.category||"other",','cat:it2.category||pd.category||"unclassified",')
 x=once(x,'cat:pd.category||items[0].cat,tax:"inc"','cat:pd.category||items[0].cat,sub:"",tax:"inc"')
 if a.startswith('function cN'):
  x=once(x,'category:row.cat,tax:row.tax','category:row.cat,subcategory:row.sub||"",tax:row.tax')
 s=s[:i]+x+s[j:]
# Receipt prompt uses per-item classification, including new codes. No external service calls made.
s=once(s,'{"name":"商品名","price":金額の数値,"tax":"税率コード"}','{"name":"商品名","price":金額の数値,"tax":"税率コード","category":"品目別カテゴリコード"}')
a=s.index('"【カテゴリコード】"+(t?');b=s.index(',"【税率コードの判断】"',a)
s=s[:a]+'"【カテゴリコード】"+reportCategories.map(c=>c.id+"="+c.label).join("、"),"商品ごとに用途・品目で分類してください。店名だけで判断しない。不明ならunclassified。"'+s[b:]
# New taxonomy is visible in the existing reports while food/dining budgets remain separate.
# Dedicated monthly breakdown uses the common major and detailed category labels.
anchor='function Ode('
extra='''function TkCategoryAnalysis({rows,shared=true,title="品目別分類（変動費）"}){
 if(!Array.isArray(rows))return null;
 const groups=new Map();
 for(const receipt of rows){if(receipt.isIncome)continue;for(const part of expenseCategoryParts(receipt,{shared})){
  const id=tkCategoryMajor(part.category),category=reportCategories.find(c=>c.id===id)||reportCategories[reportCategories.length-1];
  const group=groups.get(category.id)||{category,total:0,details:new Map()};
  const label=tkCategorySubs[part.category]?.[part.subcategory]||(part.category==="dining"?"外食・中食（詳細未設定）":part.category==="unclassified"?"未分類・内訳未確定":"詳細未設定");
  group.total+=part.total;group.details.set(label,(group.details.get(label)||0)+part.total);groups.set(category.id,group);
 }}
 const special=["invest","tax","business"];
 const line=(label,v)=>u.jsxs("div",{style:{display:"flex",justifyContent:"space-between",gap:8,fontSize:12,padding:"4px 0",color:h.t2},children:[u.jsx("span",{children:label}),u.jsx("span",{style:{fontWeight:700,whiteSpace:"nowrap"},children:se(v)})]});
 const section=(label,data)=>data.length>0&&u.jsxs("div",{style:{marginTop:10},children:[u.jsx("div",{style:{fontSize:11,color:h.t3},children:label}),...data.map(g=>u.jsxs("details",{style:{borderBottom:`1px solid ${h.glassBorder}`,padding:"6px 0"},children:[u.jsx("summary",{style:{cursor:"pointer",fontWeight:700},children:line(g.category.icon+" "+g.category.label,g.total)}),u.jsx("div",{style:{paddingLeft:16},children:[...g.details.entries()].map(([label,v])=>u.jsx("div",{children:line(label,v)},label))})]},g.category.id))]});
 const entries=[...groups.values()].sort((a,b)=>b.total-a.total);
 return u.jsxs("section",{style:{..._e({padding:14,borderRadius:14,marginBottom:12})},children:[u.jsx("div",{style:{fontWeight:800,color:h.t1},children:title}),u.jsx("div",{style:{fontSize:11,color:h.t3,marginTop:4},children:"収入は除外・値引きは反映。旧分類・詳細未設定は推測しません。既存精算・予算は変更しません。"}),entries.length===0?u.jsx("p",{children:"対象の変動費なし"}):null,section("生活支出",entries.filter(g=>!special.includes(g.category.id))),section("資産形成・税・仕事（参考）",entries.filter(g=>special.includes(g.category.id)))]});
}
'''
s=once(s,anchor,extra+anchor)
s=once(s,'children:[u.jsx(TkFamilyOverview,{totals:t,personalData:a,master:propMaster,month:propMonth,','children:[u.jsx(TkCategoryAnalysis,{rows:selectedMonthKnown?selectedRecord?.variableExpenses:null,title:"共同費・品目別分類（変動費）"}),u.jsx(TkFamilyOverview,{totals:t,personalData:a,master:propMaster,month:propMonth,')
# Personal summary card placement: category data from actual current personal expense rows.
# Add after existing personal category summary, in same view, if anchor exists later in the function.
p.write_text(s)
p=root/'finance-core.mjs';s=p.read_text()
s=once(s,'sae:shared&&finite(source.sae)?source.sae:0});','sae:shared&&finite(source.sae)?source.sae:0,...(category!=="unclassified"&&typeof source.subcategory==="string"&&source.subcategory?{subcategory:source.subcategory}:{})});')
p.write_text(s)
# Personal detail and validation of AI-suggested IDs.
p=root/'index.html';s=p.read_text()
s=once(s,'regularExp=Y-spTotal,le={};z.forEach(q=>{for(const part of expenseCategoryParts(q,{shared:false})){const U=pt(part.category,vr);le[U.id]=(le[U.id]||0)+part.total}});const pe=Object.entries(le).sort((q,U)=>U[1]-q[1]).slice(0,5),Ee=async','regularExp=Y-spTotal;const Ee=async')
a=s.index('pe.length>0&&u.jsxs("div",{style:{..._e({padding:"14px 16px",borderRadius:14,marginBottom:12})}')
b=s.index(',u.jsx("div",{style:{..._e({padding:"10px 14px",borderRadius:12,marginBottom:12}),border:',a)
s=s[:a]+'u.jsx(TkCategoryAnalysis,{rows:z,shared:false,title:"個人費・品目別分類（変動費）"})'+s[b:]
s=once(s,'tkCategorySubs[part.category]?.[part.subcategory]||','(Object.hasOwn(tkCategorySubs[part.category]||{},part.subcategory)?tkCategorySubs[part.category][part.subcategory]:null)||')
assert s.count('cat:it2.category||pd.category||"unclassified",')==2
s=s.replace('cat:it2.category||pd.category||"unclassified",','cat:reportCategories.some(c=>c.id===it2.category)?it2.category:reportCategories.some(c=>c.id===pd.category)?pd.category:"unclassified",')
assert s.count('cat:pd.category||items[0].cat,sub:"",tax:"inc"')==2
s=s.replace('cat:pd.category||items[0].cat,sub:"",tax:"inc"','cat:reportCategories.some(c=>c.id===pd.category)?pd.category:items[0].cat,sub:"",tax:"inc"')
p.write_text(s)
p=root/'ci/check-ai-integrity.mjs';s=p.read_text();s=once(s,"items:[{id:1,cat:'other'}],upd:()=>{},","items:[{id:1,cat:'other'}],reportCategories:[{id:'other'},{id:'food'},{id:'unclassified'}],upd:()=>{},");p.write_text(s)
p=root/'ci/check-month-save-outcome.mjs';s=p.read_text();s=once(s,"{id:1,name:'food',amt:'100',tax:'8',cat:'food',sp:'half'},","{id:1,name:'food',amt:'100',tax:'8',cat:'food',sub:'snacks',sp:'half'},");s=once(s,'assert.equal(row.items[1].tocchan,0);','assert.equal(row.items[0].subcategory,"snacks");assert.equal(row.items[1].tocchan,0);');p.write_text(s)
p=root/'ci/check-finance.mjs';s=p.read_text();s+="""
const taxonomy=html.slice(html.indexOf('const hn=['),html.indexOf(';let _tkIcMode=',html.indexOf('const hn=[')));
const masterCheck=vm.runInNewContext(taxonomy+';JSON.stringify({ids:tkFormCategories.map(c=>c.id),food:tkSubOptions("food"),fun:tkSubOptions("entertainment")})');
const tax=JSON.parse(masterCheck);
assert.equal(tax.ids.length,20);assert.equal(new Set(tax.ids).size,20);
assert(tax.food.some(x=>x.id==='snacks'&&x.label==='菓子・間食'&&x.category==='food'));
assert(tax.food.some(x=>x.id==='cafe'&&x.category==='dining'));
assert(tax.fun.some(x=>x.id==='toys'&&x.label==='玩具・キャラクターグッズ'));
assert.equal(expenseCategoryParts({category:'food',total:20,items:[{category:'food',total:20,subcategory:'snacks'}]},{shared:false})[0].subcategory,'snacks');
const detailFn=html.slice(html.indexOf('function TkCategoryAnalysis('),html.indexOf('function Ode(',html.indexOf('function TkCategoryAnalysis(')));
const fakeRows=[{category:'food',total:500,items:[{category:'food',subcategory:'snacks',total:100},{category:'dining',subcategory:'cafe',total:150},{category:'entertainment',subcategory:'toys',total:250}]},{category:'food',total:30,items:[{category:'food',subcategory:'__proto__',total:30}]},{category:'food',total:-100,isIncome:true}];
const tree=vm.runInNewContext(taxonomy+';'+detailFn+';JSON.stringify(TkCategoryAnalysis({rows:fakeRows,shared:false}))',{fakeRows,expenseCategoryParts,h:{},_e:x=>x,se:v=>'JPY '+v,u:{jsx:(tag,props)=>({tag,...props}),jsxs:(tag,props)=>({tag,...props})}});
for(const word of ['菓子・間食','カフェ','玩具・キャラクターグッズ','詳細未設定','JPY 280','JPY 250'])assert(tree.includes(word),word);
assert(!tree.includes('JPY -100'));
console.log('PASS: taxonomy uniqueness, food/dining hierarchy, gacha, detail persistence and analysis safety');
"""
p.write_text(s)
