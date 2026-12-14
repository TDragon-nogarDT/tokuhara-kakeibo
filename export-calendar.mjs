// Export and calendar display helpers; preserve the existing local-date semantics.
export function buildExpenseCsv(t,categoryLabel){const e=["日付","店名","合計","とっくん","さえさん","支払方法","カテゴリ","特別支出","メモ"],n=t.map(r=>[r.date||"",r.name||"",r.total||0,r.tocchan||0,r.sae||0,r.method||"",categoryLabel(r.category),r.special?"はい":"いいえ",r.memo||""]),safeCsvCell=i=>{const o=String(i??""),a=typeof i==="string"&&(/^[=+\-@\t\r\n]/.test(o)||/^\s+[=+\-@]/.test(o))?"'"+o:o;return`"${a.replace(/"/g,'""')}"`};return[e,...n].map(r=>r.map(safeCsvCell).join(",")).join(`
`)}
export const formatMonthLabel=t=>{const[e,n]=t.split("-");return`${e}年${parseInt(n)}月`};
export const formatDayLabel=t=>{if(!t)return"";const e=new Date(t+"T00:00:00"),n=["日","月","火","水","木","金","土"];return`${e.getMonth()+1}/${e.getDate()}（${n[e.getDay()]}）`};
export function tkAssetPrevMonth(month){const[y,m]=month.split("-").map(Number),d=new Date(y,m-2,1);return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`}
export function tkAssetMonthsBack(month,count=12){const out=[];let cur=month;for(let i=0;i<count;i++){out.push(cur);cur=tkAssetPrevMonth(cur)}return out.reverse()}
export function tkAssetMonthEnd(month){const[y,m]=month.split("-").map(Number),d=new Date(y,m,0);return`${month}-${String(d.getDate()).padStart(2,"0")}`}
export function tkIncomeMonthLabel(month,offset){const [y,m]=String(month).split("-").map(Number),d=new Date(y,m-1+offset,1);return d.getFullYear()+"年"+(d.getMonth()+1)+"月";}
