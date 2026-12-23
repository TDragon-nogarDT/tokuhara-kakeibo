// Prototype only: no DOM, network, storage, auth, or app writes.
// An untrusted PDF yields suggestions, never verified or saved records.
const MAX_YEN = 1_000_000_000;
const MAX_ITEMS = 5000;
const MAX_CHARS = 120000;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/u;
const TYPES = {
 salary: ['給与明細書','給与支給明細書','給与明細'],
 bonus: ['賞与明細書','賞与支給明細書','賞与明細','ボーナス明細'],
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
 taxablePay: ['課税支給額','課税支給合計']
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
export function textRows(items) {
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
  return row.spans.map(s=>s.text).join(' ');
 });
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
 try{rows=textRows(pages[0]);}catch{return fail('layout-or-limit');}
 if(!rows.length)return fail('no-text');
 const hits=[];
 const years=[];
 for(const row of rows){
  const s=compact(row);
  for(const [kind,titles] of Object.entries(TYPES)){
   for(const title of titles.map(compact)){
    if(s===title){hits.push(kind);break;}
    if(kind==='withholding'&&s.endsWith(title)){
     const y=bareYear(s.slice(0,-title.length));
     if(y!==null){hits.push(kind);years.push(String(y)+'年分');break;}
    }
   }
  }
  if(bareYear(s)!==null)years.push(s);
 }
 if(hits.length!==1||hits[0]!==expectedKind)return fail('kind-unknown-or-mismatch');
 const spec=expectedKind==='withholding'?annualFields:regularFields;
 const fields=Object.fromEntries(Object.entries(spec).map(([key,aliases])=>{
  const candidates=labelValues(rows,aliases);
  return [key,unique(candidates,s=>money(s,['incomeTax','residentTax','deductionTotal','adjustments'].includes(key)))];
 }));
 const year=expectedKind==='withholding'?unique([...years,...labelValues(rows,['対象年','年分'])],s=>bareYear(s)||bareYear(s+'年分')):null;
 const month=expectedKind==='withholding'?null:unique(labelValues(rows,['支給日','支給年月','支給月']),parsePayMonth);
 return {status:'review',kind:expectedKind,fields,year,payMonth:month};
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
