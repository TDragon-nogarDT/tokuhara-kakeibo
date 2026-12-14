// Lock behavior of existing bundled helpers before extracting modules.
// Synthetic fixtures only; no browser, credentials, network or writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const file=process.argv[2]||'index.html';
const html=fs.readFileSync(file,'utf8');
const {buildExpenseCsv}=await import(pathToFileURL(path.resolve(path.dirname(file),'export-calendar.mjs')).href);
function extract(a,b){
 const start=html.indexOf(a),end=html.indexOf(b,start+a.length);
 assert(start>=0&&end>start&&html.indexOf(a,start+1)===-1,'Review source boundary: '+a);
 return html.slice(start,end);
}
const {recurringForMonth,mergeRecurring}=await import(pathToFileURL(path.resolve(path.dirname(file),'personal-recurring.mjs')).href);
const recurring=extract('__tkRecurringForMonth=',',HO={');
assert.equal(recurring,'__tkRecurringForMonth=(t,e,n,r)=>recurringForMonth(t,e,n,r,eN())');
assert.equal(html.split('import { recurringForMonth, mergeRecurring as __tkMergeRecurring } from "./personal-recurring.mjs";').length,2);
const csv=extract('function ode(t){','function Dl(t,e,forceLive)');
assert.equal(csv,'function ode(t){return buildExpenseCsv(t,xu)}');
const ctx=vm.createContext({buildExpenseCsv,recurringForMonth,__tkMergeRecurring:mergeRecurring,eN:()=> '2026-12',xu:id=>id==='food'?'食費':'その他'});
vm.runInContext('const '+recurring+';\n'+csv,ctx,{timeout:1000});
const run=expr=>JSON.parse(JSON.stringify(vm.runInContext(expr,ctx,{timeout:1000})));
const master={personalRecurring:{tocchan:[{id:'always',total:100},{id:'start',total:200},{id:'end',total:300},{id:'future',total:400}],sae:[{id:'other',total:500}]},_personalRecurringStartMonths:{tocchan:{start:'2026-12',future:'2027-01'}},_personalRecurringEndMonths:{tocchan:{end:'2026-12'}}};
const snapshot=[{id:'always',total:50},{id:'start',total:20},{id:'end',total:30},{id:'future',total:40},{id:'historic',total:70}];
const before=JSON.stringify({master,snapshot});
const ids=(month,snap=snapshot,person='tocchan')=>run('__tkRecurringForMonth('+[master,person,month,snap].map(x=>JSON.stringify(x)).join(',')+')');
assert.deepEqual(ids('2026-11'),[{id:'always',total:50},{id:'end',total:30},{id:'historic',total:70}]);
assert.deepEqual(ids('2026-12'),[{id:'always',total:100},{id:'start',total:200}]);
assert.deepEqual(ids('2027-01'),[{id:'always',total:100},{id:'start',total:200},{id:'future',total:400}]);
assert.deepEqual(ids('2026-11',[]),[]);
assert.deepEqual(ids('2026-11',null),[{id:'always',total:100},{id:'end',total:300}]);
assert.deepEqual(ids('2026-12',null,'sae'),[{id:'other',total:500}]);
assert.deepEqual(run('__tkRecurringForMonth({}, "tocchan", "2026-12", null)'),[]);
assert.equal(JSON.stringify({master,snapshot}),before);
const existing=[{id:'hidden',total:80},{id:'edit',total:100},{id:'remove',total:200},{id:'later',total:90}];
const visible=[existing[1],existing[2]],edited=[{id:'edit',total:111},{id:'new',total:222}];
const merge=(a,b,c)=>run('__tkMergeRecurring('+[a,b,c].map(x=>JSON.stringify(x)).join(',')+')');
assert.deepEqual(merge(existing,visible,edited),[existing[0],edited[0],existing[3],edited[1]]);
assert.deepEqual(merge(existing,[],[]),existing);
assert.deepEqual(merge([],[],edited),edited);
const data=[{date:'2026-12-01',name:'=1+1',total:-100,tocchan:-50,sae:-50,method:'共同口座',category:'food',special:true,memo:'a,"b"\nnext'}];
const result=run('ode('+JSON.stringify(data)+')');
assert.equal(result, '"日付","店名","合計","とっくん","さえさん","支払方法","カテゴリ","特別支出","メモ"\n"2026-12-01","\'=1+1","-100","-50","-50","共同口座","食費","はい","a,""b""\nnext"');
for(const input of ['+1','-1','@SUM(1)','\t=1','\rtest','\ntext','  =1']){
 const value=run('ode('+JSON.stringify([{name:input}])+')');
 assert(value.includes('"\''+input+'"'),'CSV unsafe text was not escaped');
}
assert.equal(run('ode([])').split('\n').length,1);
console.log('PASS: bundled recurring month boundaries, snapshot/empty behavior, merge of visible and hidden entries, CSV escaping and signed numeric values');
