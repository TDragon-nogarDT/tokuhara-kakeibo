// Export and calendar display helpers; preserve the existing local-date semantics.
export function buildExpenseCsv(t,categoryLabel){const e=["日付","店名","合計","とっくん","さえさん","支払方法","カテゴリ","特別支出","メモ"],n=t.map(r=>[r.date||"",r.name||"",r.total||0,r.tocchan||0,r.sae||0,r.method||"",categoryLabel(r.category),r.special?"はい":"いいえ",r.memo||""]),safeCsvCell=i=>{const o=String(i??""),a=typeof i==="string"&&(/^[=+\-@\t\r\n]/.test(o)||/^\s+[=+\-@]/.test(o))?"'"+o:o;return`"${a.replace(/"/g,'""')}"`};return[e,...n].map(r=>r.map(safeCsvCell).join(",")).join(`
`)}
export const formatMonthLabel=t=>{const[e,n]=t.split("-");return`${e}年${parseInt(n)}月`};
export const formatDayLabel=t=>{if(!t)return"";const e=new Date(t+"T00:00:00"),n=["日","月","火","水","木","金","土"];return`${e.getMonth()+1}/${e.getDate()}（${n[e.getDay()]}）`};
export function tkAssetPrevMonth(month){const[y,m]=month.split("-").map(Number),d=new Date(y,m-2,1);return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`}
export function tkAssetMonthsBack(month,count=12){const out=[];let cur=month;for(let i=0;i<count;i++){out.push(cur);cur=tkAssetPrevMonth(cur)}return out.reverse()}
export function tkAssetMonthEnd(month){const[y,m]=month.split("-").map(Number),d=new Date(y,m,0);return`${month}-${String(d.getDate()).padStart(2,"0")}`}
export function tkIncomeMonthLabel(month,offset){const [y,m]=String(month).split("-").map(Number),d=new Date(y,m-1+offset,1);return d.getFullYear()+"年"+(d.getMonth()+1)+"月";}

// Statement import, deliberately local-only; no bank-specific assumptions or automatic
// booking of transfers, refunds, card repayments or previously recorded spending.
export const STATEMENT_MAX_BYTES=1024*1024, STATEMENT_MAX_ROWS=500, STATEMENT_MAX_SELECTED=50;
export function parseStatementCsv(text){
  if(typeof text!=='string'||text.length>STATEMENT_MAX_BYTES||text.includes('\0')||text.includes('\uFFFD'))throw Error('CSVの文字コードまたは容量を確認してください');
  text=text.replace(/^\uFEFF/,'');
  const rows=[];let row=[],cell='',state='start';
  const pushCell=()=>{if(cell.length>4096)throw Error('CSVの項目が長すぎます');row.push(cell);cell='';state='start';if(row.length>80)throw Error('CSVの列数が多すぎます')};
  const pushRow=()=>{pushCell();if(row.some(c=>c.trim()!=='')){rows.push(row);if(rows.length>STATEMENT_MAX_ROWS+1)throw Error('CSVは500明細以内に分けてください')}row=[]};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(state==='quote'){
      if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else state='closed'}else cell+=c;
      continue;
    }
    if(c===','){pushCell();continue}
    if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;pushRow();continue}
    if(state==='closed')throw Error('CSVの引用符が不正です');
    if(c==='"'){if(state!=='start')throw Error('CSVの引用符が不正です');state='quote';continue}
    state='plain';cell+=c;
  }
  if(state==='quote')throw Error('CSVの引用符が閉じていません');
  if(row.length||cell||state!=='start')pushRow();
  if(rows.length<2||rows[0].length<3)throw Error('先頭行に列名、続く行に明細があるCSVを選択してください');
  // Reject ragged records rather than shifting date/name/amount columns.
  if(rows.some(r=>r.length!==rows[0].length))throw Error('CSVの列数が行ごとに異なります。説明行・合計行を除いてください');
  return {headers:rows[0],rows:rows.slice(1)};
}
export function decodeStatementCsv(bytes,encoding){
  if(!['utf-8','shift_jis'].includes(encoding)||!(bytes instanceof Uint8Array)||bytes.byteLength>STATEMENT_MAX_BYTES)throw Error('CSVは1MB以内・UTF-8またはShift_JISにしてください');
  return parseStatementCsv(new TextDecoder(encoding,{fatal:true}).decode(bytes));
}
function statementDate(v){
  const m=String(v).trim().match(/^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/);
  if(!m)return null;
  const date=m[1]+'-'+m[3].padStart(2,'0')+'-'+m[4].padStart(2,'0');
  return Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date?date:null;
}
function statementMoney(v){
  const s=String(v).normalize('NFKC').trim();
  if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return null;
  const n=Number(s.replace(/,/g,''));
  return Number.isSafeInteger(n)&&Math.abs(n)<=100000000?n:null;
}
const statementName=v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ');
const statementKey=r=>JSON.stringify([r.date,statementName(r.name),r.total]);
export function previewStatement({table,columns,polarity,month,existing}){
  if(!table||!Array.isArray(table.headers)||!Array.isArray(table.rows)||!Array.isArray(existing)||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!['positive','negative'].includes(polarity))throw Error('対象月・金額の符号を指定してください');
  const idx=[columns.date,columns.name,columns.amount];
  if(new Set(idx).size!==3||idx.some(i=>!Number.isInteger(i)||i<0||i>=table.headers.length))throw Error('日付・名称・金額の異なる列を指定してください');
  const rows=table.rows.map((r,index)=>{
    const date=statementDate(r[idx[0]]),name=String(r[idx[1]]??'').trim(),raw=statementMoney(r[idx[2]]);
    const total=raw===null?null:Math.abs(raw);
    const status=!date||!name||name.length>160||/[\u0000-\u001f\u007f]/.test(name)||total===null?'invalid':date.slice(0,7)!==month?'other_month':raw===0||(polarity==='positive'?raw<0:raw>0)?'opposite_sign':'ready';
    return {index,date,name,total,raw,status};
  });
  const keys=new Map();
  for(const r of rows)if(r.status==='ready'){const k=statementKey(r);keys.set(k,(keys.get(k)||0)+1)}
  const existingKeys=new Set(existing.map(statementKey));
  const existingAmounts=new Set(existing.map(r=>JSON.stringify([r.date,r.total])));
  return rows.map(r=>r.status!=='ready'?r:{...r,status:keys.get(statementKey(r))>1?'duplicate_file':existingKeys.has(statementKey(r))?'duplicate_existing':'ready',
    similar:existingAmounts.has(JSON.stringify([r.date,r.total]))});
}
export function buildStatementExpenseRows({preview,selected,method,category,split,methods,categories,makeId}){
  if(!Array.isArray(selected)||selected.length<1||selected.length>STATEMENT_MAX_SELECTED||new Set(selected).size!==selected.length||
    !methods.includes(method)||!categories.includes(category)||!['half','tocchan','sae'].includes(split))throw Error('支出・カテゴリ・支払方法・分担を確認してください（最大50件）');
  const byIndex=new Map(preview.map(r=>[r.index,r])),ids=new Set();
  return selected.map(i=>{
    const r=byIndex.get(i);
    if(!r||r.status!=='ready'||!Number.isSafeInteger(r.total)||r.total<=0||!r.date||!r.name)throw Error('対象外の明細は登録できません');
    const id=makeId();if(typeof id!=='string'||!id||ids.has(id))throw Error('取引IDが重複しました');ids.add(id);
    const tocchan=split==='half'?Math.round(r.total/2):split==='tocchan'?r.total:0;
    return {id,date:r.date,name:r.name,total:r.total,rawAmt:String(r.total),category,tocchan,sae:r.total-tocchan,sp:split,shareMode:'yen',shareAnchor:'tc',method,memo:'',special:false,tax:'inc',isIncome:false,settled:false};
  });
}
