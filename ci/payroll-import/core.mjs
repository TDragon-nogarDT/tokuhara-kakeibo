// Prototype only: no DOM, network, storage, auth, or app writes.
// An untrusted PDF yields suggestions, never verified or saved records.
const MAX_YEN = 1_000_000_000;
const MAX_ITEMS = 5000;
const MAX_CHARS = 120000;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/u;
const TYPES = {
 salary: ['給与明細書','給与支給明細書','給与明細','給与支給明細','給料支給明細書','給料明細書','給料支給明細','給料明細'],
 bonus: ['賞与明細書','賞与支給明細書','賞与明細','賞与支給明細','ボーナス明細','ボーナス明細書'],
 withholding: ['給与所得の源泉徴収票']
};
const regularFields = {
 gross: ['総支給額','支給合計','総支給金額','支給額合計'],
 net: ['差引支給額','差引支給金額','差引支給合計'],
 incomeTax: ['所得税','源泉所得税'],
 residentTax: ['住民税'],
 socialInsurance: ['社会保険料合計','社会保険料等合計'],
 otherDeductions: ['その他控除合計','その他控除額合計'],
 adjustments: ['調整額'],
 deductionTotal: ['控除合計','控除額合計','総控除額'],
 nonTaxablePay: ['非課税支給額','非課税支給合計'],
 taxablePay: ['課税支給額','課税支給合計','課税支給総額']
};
const annualFields = {
 payment: ['支払金額'],
 employmentIncome: ['給与所得控除後の金額（調整控除後）','給与所得控除後の金額'],
 incomeDeductions: ['所得控除の額の合計額'],
 withholdingTax: ['源泉徴収税額'],
 socialInsuranceTotal: ['社会保険料等の金額'],
 basicDeduction: ['基礎控除の額'],
 spouseDeduction: ['配偶者（特別）控除の額'],
 lifeInsuranceDeduction: ['生命保険料の控除額'],
 earthquakeInsuranceDeduction: ['地震保険料の控除額'],
 housingLoanTaxCredit: ['住宅借入金等特別控除の額']
};
const norm = s => s.normalize('NFKC').replace(/[\u0009\u0020\u00a0\u3000]+/gu,' ').trim();
const compact = s => norm(s).replace(/ /gu,'');
const fail = reason => ({ status:'manual', reason, kind:null, fields:{}, year:null, payMonth:null });
const money = (s,signed=false) => {
 const x=norm(s).replace(/ *円$/u,'').trim();
 if(!/^-?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/u.test(x))return null;
 if(!signed&&x.startsWith('-'))return null;
 const n=Number(x.replace(/,/gu,''));
 return Number.isSafeInteger(n)&&Math.abs(n)<=MAX_YEN ? n : null;
};
// Only horizontal, left-to-right glyph rows are supported by this initial
// extractor. Never infer associations from PDF stream order alone.
function geometryRows(items) {
 if(!Array.isArray(items)||items.length>MAX_ITEMS)throw Error('item-limit');
 let count=0;
 const spans=[];
 for(const i of items) {
  if(typeof i?.str!=='string')continue;
  count+=i.str.length;
  if(count>MAX_CHARS)throw Error('character-limit');
  if(!i.str.trim())continue;
  if(!Array.isArray(i.transform)||i.transform.length!==6||!i.transform.every(Number.isFinite))throw Error('geometry');
  if(i.dir&&i.dir!=='ltr')throw Error('geometry');
  const [a,b,c,d,x,y]=i.transform;
  if(a<=0||d<=0||Math.abs(b)>0.01||Math.abs(c)>0.01||!Number.isFinite(i.width)||i.width<0)throw Error('geometry');
  spans.push({text:norm(i.str),x,y,width:i.width,height:d});
 }
 spans.sort((a,b)=>b.y-a.y||a.x-b.x);
 const groups=[];
 for(const s of spans) {
  const last=groups.at(-1);
  const tolerance=Math.min(2, Math.max(0.5,s.height*0.13));
  if(last&&Math.abs(s.y-last.y)<=tolerance) last.spans.push(s);
  else groups.push({y:s.y,spans:[s]});
 }
 return groups.map(row=>{
  row.spans.sort((a,b)=>a.x-b.x);
  for(let i=1;i<row.spans.length;i++){
   const p=row.spans[i-1],n=row.spans[i];
   if(n.x<p.x+p.width-1.5)throw Error('overlap');
  }
  return {...row,text:row.spans.map(s=>s.text).join(' ')};
 });
}
export function textRows(items){return geometryRows(items).map(r=>r.text);}
// Preserve physical positions instead of relying on PDF stream order. A wide
// space between spans marks a possible cell boundary, not a new amount.
function rowCells(row){
 const cells=[];
 for(const span of row.spans){
  const last=cells.at(-1),end=span.x+span.width;
  if(last&&span.x-last.end<=Math.max(4,Math.min(last.height,span.height)*0.65)){
   last.text+=' '+span.text;last.end=Math.max(last.end,end);
  }else cells.push({text:span.text,x:span.x,end,height:span.height});
 }
 return cells;
}
// Match an entire known label, never a substring of arbitrary document text.
function tableRows(rows,spec){
 const aliases=new Map(Object.entries(spec).flatMap(([k,a])=>a.map(v=>[compact(v),k])));
 const result=new Map();
 for(let i=0;i<rows.length-1;i++){
  const header=rowCells(rows[i]),body=rows[i+1];
  if(header.length<2||header.some(c=>!aliases.has(compact(c.text))))continue;
  const keys=header.map(c=>aliases.get(compact(c.text)));
  if(new Set(keys).size!==keys.length)continue;
  const heights=header.map(c=>c.height),height=Math.max(...heights),dy=rows[i].y-body.y;
  if(dy<Math.min(...heights)*0.45||dy>height*3.5)continue;
  const cuts=header.slice(0,-1).map((c,j)=>(c.end+header[j+1].x)/2);
  const left=header[0].x-Math.min(36,(header[1].x-header[0].end)/2);
  const right=header.at(-1).end+Math.min(36,(header.at(-1).x-header.at(-2).end)/2);
  const columns=[left,...cuts,right];
  const values=header.map(()=>[]);
  let safe=true;
  for(const c of rowCells(body)){
   // One complete numeric cell, physically contained in one column.
   const idx=keys.findIndex((_,j)=>c.x>=columns[j]-0.5&&c.end<=columns[j+1]+0.5);
   if(idx<0||money(c.text,true)===null||values[idx].length){safe=false;break;}
   values[idx].push(c.text);
  }
  if(!safe||!values.some(v=>v.length))continue;
  // A second nearby numeric-only row could be a second record or a split
  // amount (e.g. thousands/yen). Do not silently select the first.
  const next=rows[i+2];
  if(next&&body.y-next.y<=height*3.5&&rowCells(next).every(c=>money(c.text,true)!==null))continue;
  result.set(i,Object.fromEntries(keys.map((k,j)=>[k,values[j][0]??''])));
 }
 return result;
}
function bareYear(raw) {
 if(/\d +\d/u.test(norm(raw)))return null;
 const s=compact(raw);
 let m=s.match(/^(\d{4})年分$/u);
 if(m){const y=+m[1];return y>=1900&&y<=9998?y:null;}
 m=s.match(/^(令和|平成|昭和)(元|\d{1,2})年分$/u);
 if(!m)return null;
 const n=m[2]==='元'?1:+m[2];
 const cap={令和:99,平成:31,昭和:64}[m[1]];
 return n>=1&&n<=cap?{令和:2018,平成:1988,昭和:1925}[m[1]]+n:null;
}
function parsePayMonth(raw) {
 if(/\d +\d/u.test(norm(raw)))return null;
 const s=compact(raw);
 let m=s.match(/^(\d{4})[年/.-](\d{1,2})(?:月(?:(\d{1,2})日)?|[/.-](\d{1,2}))?$/u);
 let y,mo,day;
 if(m){y=+m[1];mo=+m[2];day=m[3]||m[4];}
 else {
  m=s.match(/^(令和|平成|昭和)(元|\d{1,2})年(\d{1,2})月(?:(\d{1,2})日)?$/u);
  if(!m)return null;
  y=bareYear(m[1]+m[2]+'年分');mo=+m[3];day=m[4];
 }
 if(!y||y<1900||y>9998||mo<1||mo>12)return null;
 if(day&&(+day<1||+day>new Date(Date.UTC(y,mo,0)).getUTCDate()))return null;
 return String(y)+'-'+String(mo).padStart(2,'0');
}
// A payroll page may contain several independent tables on the same line.
// Only use contiguous exact headers and the immediately following local row.
// Auxiliary headers delimit cells; their contents are never returned.
const monthlyDateLabels=['支給日','支給年月','支給月'];
const monthlyAuxiliary={
 _separate:['別途支給金品','別途支給額'],
 _advance:['当月前渡金','前渡金'],
 _name:['氏名','従業員氏名'],
 _code:['氏名コード','社員番号','従業員番号'],
 _sex:['性別']
};
function localMonthlyTables(rows){
 const spec={...regularFields,...monthlyAuxiliary,payMonth:monthlyDateLabels};
 const aliases=new Map(Object.entries(spec).flatMap(([k,a])=>a.map(v=>[compact(v),k])));
 const result=new Map();
 const cellRows=rows.map(rowCells);
 for(let i=0;i<rows.length-1;i++){
  const cells=cellRows[i];
  const known=c=>aliases.get(compact(c.text));
  for(let start=0;start<cells.length;){
   if(!known(cells[start])){start++;continue;}
   let end=start+1;while(end<cells.length&&known(cells[end]))end++;
   const header=cells.slice(start,end);const keys=header.map(known);
   const leftNeighbor=cells[start-1],rightNeighbor=cells[end];start=end;
   if(header.length<2||new Set(keys).size!==keys.length)continue;
   const h=Math.max(...header.map(c=>c.height));
   const first=header[0],last=header.at(-1);
   const left=Math.max(first.x-Math.min(36,(header[1].x-first.end)/2),leftNeighbor?(leftNeighbor.end+first.x)/2:-Infinity);
   const right=Math.min(last.end+Math.min(60,(last.x-header.at(-2).end)/2),rightNeighbor?(last.end+rightNeighbor.x)/2:Infinity);
   const columns=[left,...header.slice(0,-1).map((c,j)=>(c.end+header[j+1].x)/2),right];
   // Rows belonging entirely to an independent side table may occur between
   // the local header and its amount row. Skip only rows with no intersection
   // with this table, never rows containing text or unexpected cells inside it.
   const inRange=c=>c.end>=left&&c.x<=right;
   let bodyIndex=i+1;
   while(bodyIndex<rows.length&&rows[i].y-rows[bodyIndex].y<=h*3.5&&!cellRows[bodyIndex].some(inRange))bodyIndex++;
   if(bodyIndex>=rows.length)continue;
   const body=rows[bodyIndex],dy=rows[i].y-body.y;
   if(dy<Math.min(...header.map(c=>c.height))*0.45||dy>h*3.5)continue;
   const values=header.map(()=>[]);
   let safe=true;
   for(const c of cellRows[bodyIndex]){
    if(!inRange(c))continue;
    const j=keys.findIndex((_,k)=>c.x>=columns[k]-0.5&&c.end<=columns[k+1]+0.5);
    if(j<0||values[j].length){safe=false;break;}
    const key=keys[j];
    if(key==='payMonth'?parsePayMonth(c.text)===null:
     ['_name','_code','_sex'].includes(key)?!c.text.trim():money(c.text,true)===null){safe=false;break;}
    values[j].push(c.text);
   }
   if(!safe||!values.some(v=>v.length))continue;
   // A second nearby numeric/date-only local row makes the mapping ambiguous.
   let nextIndex=bodyIndex+1;
   while(nextIndex<rows.length&&body.y-rows[nextIndex].y<=h*3.5&&!cellRows[nextIndex].some(inRange))nextIndex++;
   const next=rows[nextIndex];
   if(next&&body.y-next.y<=h*3.5){
    const c=cellRows[nextIndex].filter(inRange);
    if(c.length&&c.every(v=>money(v.text,true)!==null||parsePayMonth(v.text)!==null))continue;
   }
   const mapped=result.get(i)||{};
   for(const [j,key] of keys.entries())if(!key.startsWith('_')){
    // Preserve ambiguity in duplicate header groups, including blanks.
    (mapped[key]??=[]).push(values[j][0]??'');
   }
   result.set(i,mapped);
  }
 }
 return result;
}
function labelValues(rows, aliases) {
 const out=[];
 for(const row of rows) {
  const s=norm(row);
  // Compare only the label with whitespace ignored. Preserve the amount tail:
  // separate numeric groups such as "10 20" are not a single number.
  for(const alias of aliases.map(compact).sort((a,b)=>b.length-a.length)){
   let pos=0, matched=0;
   while(pos<s.length&&matched<alias.length){
    if(s[pos]===' '){pos++;continue;}
    if(s[pos]!==alias[matched])break;
    pos++;matched++;
   }
   if(matched!==alias.length)continue;
   const tail=s.slice(pos).trim();
   if(!tail||/^[:：]/u.test(tail)||/^[0-9-]/u.test(tail)||/^(令和|平成|昭和)/u.test(tail)){
    out.push(tail.replace(/^:/u,'').trim());break;
   }
  }
 }
 return out;
}
const unique = (arr,parse) => {
 if(arr.length!==1)return {value:null,state:arr.length?'ambiguous':'unread'};
 if(!arr[0])return {value:null,state:'blank'};
 const value=parse(arr[0]);
 return value===null?{value:null,state:'unread'}:{value,state:'candidate'};
};
export function parsePayrollCandidates(pages,expectedKind) {
 if(!Object.hasOwn(TYPES,expectedKind))throw Error('kind');
 // A single page is the initial supported scope. Do not combine copies or
 // multiple employees. No page text or source filename is returned.
 if(!Array.isArray(pages)||pages.length!==1)return fail('one-page-only');
 let rows;
 try{rows=geometryRows(pages[0]);}catch{return fail('layout-or-limit');}
 if(!rows.length)return fail('no-text');
 const hits=[];
 const years=[];
 const titleEntries=Object.entries(TYPES).flatMap(([kind,titles])=>titles.map(title=>[kind,compact(title)]));
 const exactTitle=s=>{
  for(const [kind,title] of titleEntries){
   if(s===title)return {kind,year:null};
   if(kind==='withholding'&&s.endsWith(title)){
    const year=bareYear(s.slice(0,-title.length));
    if(year!==null)return {kind,year};
   }
  }
  return null;
 };
 const add=match=>{hits.push(match.kind);if(match.year!==null)years.push(String(match.year)+'年分');};
 for(const row of rows){
  const line=compact(row.text);
  if(exactTitle(line)){add(exactTitle(line));continue;}
  const cells=rowCells(row).map(c=>compact(c.text));
  for(const cell of cells)if(bareYear(cell)!==null)years.push(cell);
  const matches=cells.map(exactTitle).filter(Boolean);
  if(matches.length){matches.forEach(add);continue;}
  // PDF text may split a title at a wider glyph gap, or merge it with a
  // neighbouring cell. Match whole spans only, preferring the longest exact
  // sequence without counting its shorter aliases twice.
  const before=hits.length;
  for(let i=0;i<row.spans.length;){
   let combined='',best=null,end=i;
   for(let j=i;j<Math.min(i+18,row.spans.length);j++){
    const cur=row.spans[j],prev=row.spans[j-1];
    if(j>i&&(cur.x-prev.x-prev.width>Math.max(5,Math.min(prev.height,cur.height)*1.4)||Math.max(prev.height,cur.height)>1.6*Math.min(prev.height,cur.height)))break;
    combined+=compact(cur.text);
    const match=exactTitle(combined);
    if(match){best=match;end=j;}
   }
   if(best){add(best);i=end+1;}else i++;
  }
  // Some PDF producers combine multiple spans into one text item. Recover an
  // exact sequence of whitespace-delimited tokens, not arbitrary substrings.
  if(hits.length===before){
   const tokens=norm(row.text).split(' ');
   for(let i=0;i<tokens.length;){
    let combined='',best=null,end=i;
    for(let j=i;j<Math.min(i+18,tokens.length);j++){
     combined+=tokens[j];
     const match=exactTitle(combined);
     if(match){best=match;end=j;}
    }
    if(best){add(best);i=end+1;}else i++;
   }
  }
 }
 if(hits.length>1||hits.length===1&&hits[0]!==expectedKind)return fail('kind-unknown-or-mismatch');
 const kindUnconfirmed=hits.length===0;
 // Embedded strings never count as a positive match. Conflicting document
 // types (even if embedded in a longer cell) block the user-confirmation path.
 if(kindUnconfirmed&&rows.some(r=>titleEntries.some(([kind,title])=>kind!==expectedKind&&compact(r.text).includes(title))))return fail('kind-unknown-or-mismatch');
 const spec=expectedKind==='withholding'?annualFields:regularFields;
 const table=tableRows(rows,spec);
 const local=expectedKind==='withholding'?new Map():localMonthlyTables(rows);
 const fields=Object.fromEntries(Object.entries(spec).map(([key,aliases])=>{
  const candidates=rows.flatMap((row,i)=>{
   if(local.get(i)?.[key])return local.get(i)[key];
   if(table.has(i)&&Object.hasOwn(table.get(i),key))return [table.get(i)[key]];
   // Keep the strict original line matching, then inspect separately aligned
   // cells only when the entire row gave no match.
   const direct=labelValues([row.text],aliases);
   return direct.length?direct:labelValues(rowCells(row).map(c=>c.text),aliases);
  });
  return [key,unique(candidates,s=>money(s,['incomeTax','residentTax','deductionTotal','adjustments'].includes(key)))];
 }));
 const year=expectedKind==='withholding'?unique([...years,...labelValues(rows.map(r=>r.text),['対象年','年分'])],s=>bareYear(s)||bareYear(s+'年分')):null;
 const month=expectedKind==='withholding'?null:unique(rows.flatMap((r,i)=>local.get(i)?.payMonth??(labelValues([r.text],monthlyDateLabels).length?labelValues([r.text],monthlyDateLabels):labelValues(rowCells(r).map(c=>c.text),monthlyDateLabels))),parsePayMonth);
 if(kindUnconfirmed){
  const labelsFound=rows.some(r=>Object.values(spec).some(aliases=>aliases.some(alias=>compact(r.text).includes(compact(alias)))));
  // Never infer a type from amounts alone. A monthly candidate requires a
  // unique explicit pay month and three independent amount labels; the user
  // must confirm the type before applying anything. Annual forms stay strict.
  if(expectedKind==='withholding'||month?.state!=='candidate'||!['gross','net','deductionTotal'].every(k=>fields[k].state==='candidate')||fields.net.value>fields.gross.value)
   return {...fail(labelsFound?'kind-title-with-labels':'kind-title-not-found'),diagnostic:Object.fromEntries(
    (expectedKind==='withholding'?[['payment',fields.payment],['withholdingTax',fields.withholdingTax],['employmentIncome',fields.employmentIncome],['year',year]]:[['gross',fields.gross],['net',fields.net],['deductionTotal',fields.deductionTotal],['payMonth',month]])
    .map(([key,value])=>[key,value.state]))};
 }
 return {status:'review',kind:expectedKind,fields,year,payMonth:month,...(kindUnconfirmed?{kindState:'user-confirm'}:{})};
}
export function targetPayrollSheet(kind,payMonth){
 if(!['salary','bonus'].includes(kind)||!MONTH.test(payMonth))throw Error('month-or-kind');
 const y=Number(payMonth.slice(0,4)),m=Number(payMonth.slice(5));
 if(y<1900||y>9998)throw Error('month-or-kind');
 if(kind==='bonus')return payMonth;
 return String(y+(m===12?1:0))+'-'+String(m===12?1:m+1).padStart(2,'0');
}
// Produces only a proposal; no writer is called. Missing/unread fields never
// replace existing values. The caller still needs CAS, lock and user review.
export function proposeMonthlyValues(kind,payMonth,selectedSheet,existing,reviewed){
 if(targetPayrollSheet(kind,payMonth)!==selectedSheet)throw Error('sheet-mismatch');
 if(!existing||typeof existing!=='object'||!reviewed||typeof reviewed!=='object')throw Error('review');
 const keys=kind==='salary'?['grossIncome','income']:['grossBonus','bonus'];
 const out={};
 for(const [i,name] of ['gross','net'].entries()){
  if(!Object.hasOwn(reviewed,name)||reviewed[name]===null)continue;
  const n=reviewed[name];
  if(!Number.isSafeInteger(n)||n<0||n>MAX_YEN)throw Error('review');
  out[keys[i]]=n;
 }
 return {changes:out,preview:{...existing,...out}};
}
