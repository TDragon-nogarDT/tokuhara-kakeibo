// Test the shipped recurring module and the actual HTML caller paths; synthetic data only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const {recurringForMonth:select,mergeRecurring:merge}=await import(pathToFileURL(path.resolve(root,'personal-recurring.mjs')).href);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html.split('import { recurringForMonth, mergeRecurring as __tkMergeRecurring } from "./personal-recurring.mjs";').length,2);
assert.equal([...html.matchAll(/\b__tkRecurringForMonth\(/g)].length,9);
assert(html.includes('assetHousehold=viewMode==="asset"')&&html.includes('__tkRecurringForMonth(propMaster,p,propMonth,a?.[p]?._recurringSnapshot)'), 'Read-only asset flow uses existing period-aware selector');
assert.equal([...html.matchAll(/\b__tkMergeRecurring\(/g)].length,1);
const master={personalRecurring:{tocchan:[{id:'old',total:100},{id:'new',total:200},{id:'ended',total:300},{id:'next',total:400}],sae:[{id:'new',total:500}]},_personalRecurringStartMonths:{tocchan:{new:'2026-12',next:'2027-01'},sae:{new:'2027-02'}},_personalRecurringEndMonths:{tocchan:{ended:'2026-12'}}};
const snap=[{id:'old',total:50},{id:'new',total:20},{id:'ended',total:30},{id:'next',total:40},{id:'historic',total:70}];
const before=JSON.stringify({master,snap});
for(const [month,expected] of [['2026-11',['old','ended','historic']],['2026-12',['old','new']],['2027-01',['old','new','next']]])assert.deepEqual(select(master,'tocchan',month,snap,'2026-12').map(x=>x.id),expected);
assert.equal(select(master,'tocchan','2026-11',snap,'2026-12')[0].total,50);
assert.equal(select(master,'tocchan','2026-12',snap,'2026-12')[0].total,100);
assert.deepEqual(select(master,'tocchan','2026-11',[],'2026-12'),[]);
assert.deepEqual(select(master,'tocchan','2026-11',undefined,'2026-12').map(x=>x.id),['old','ended']);
assert.deepEqual(select(master,'sae','2027-01',null,'2026-12'),[]);
assert.equal(select(master,'sae','2027-02',null,'2026-12')[0].total,500);
assert.deepEqual(select(null,'tocchan','2026-12',null,'2026-12'),[]);
assert.equal(JSON.stringify({master,snap}),before);
// Exercise exact bundled snapshot selection expression, not a reimplementation.
const marker='let finalRe={...next,_recurringSnapshot:';
const a=html.indexOf(marker),b=html.indexOf('};',a);
assert(a>=0&&b>a&&html.indexOf(marker,a+1)===-1);
const snapshotExpr=html.slice(a+marker.length,b);
let current='2026-12';
const wrapper='(t,e,n,r)=>recurringForMonth(t,e,n,r,eN())';
function snapshot(month,next){
 const ctx=vm.createContext({recurringForMonth:select,eN:()=>current,R:master,person:'tocchan',month,next});
 return JSON.parse(JSON.stringify(vm.runInContext('const __tkRecurringForMonth='+wrapper+';'+snapshotExpr,ctx)));
}
assert.deepEqual(snapshot('2026-11',{_recurringSnapshot:snap}),snap);
assert.deepEqual(snapshot('2026-11',{_recurringSnapshot:[]}),[]);
assert.deepEqual(snapshot('2026-11',{}),select(master,'tocchan','2026-11',null,current));
assert.deepEqual(snapshot('2026-12',{_recurringSnapshot:snap}),select(master,'tocchan','2026-12',null,current));
assert.deepEqual(snapshot('2027-01',{_recurringSnapshot:snap}),select(master,'tocchan','2027-01',null,current));
current='2027-01';
assert.deepEqual(snapshot('2026-12',{_recurringSnapshot:snap}),snap);
// Test the candidate's exact root-save recurring snapshot function too.
const rootMarker='recurringSnapshot:(data,month,person,next)=>';
const rootStart=html.indexOf(rootMarker),rootEnd=html.indexOf(',beforePut',rootStart);
assert(rootStart>=0&&rootEnd>rootStart&&html.indexOf(rootMarker,rootStart+1)===-1);
const rootSnapshotExpr=html.slice(rootStart+'recurringSnapshot:'.length,rootEnd);
const rootData={'tokuhara-master-v2':JSON.stringify(master)};
function rootSnapshot(month,next,person='tocchan'){
 const ctx=vm.createContext({recurringForMonth:select,eN:()=>current,rootData,month,next,person});
 return JSON.parse(JSON.stringify(vm.runInContext('const __tkRecurringForMonth='+wrapper+';('+rootSnapshotExpr+')(rootData,month,person,next)',ctx)));
}
current='2026-12';
for(const month of ['2026-11','2026-12','2027-01'])for(const next of [{},{_recurringSnapshot:snap},{_recurringSnapshot:[]}])assert.deepEqual(rootSnapshot(month,next),snapshot(month,next));
assert.deepEqual(rootSnapshot('2027-02',{},'sae'),select(master,'sae','2027-02',null,current));
current='2027-01';
assert.deepEqual(rootSnapshot('2026-12',{_recurringSnapshot:snap}),snap);
// Hidden master rows must survive edits to the displayed subset.
const base=[{id:'hidden',total:9},{id:'edit',total:10},{id:'remove',total:20},{id:'future',total:30}];
const visible=[base[1],base[2]],edited=[{id:'edit',total:0},{id:'added',total:40}];
const old=JSON.stringify({base,visible,edited});
assert.deepEqual(merge(base,visible,edited),[base[0],edited[0],base[3],edited[1]]);
assert.deepEqual(merge(base,visible,[]),[base[0],base[3]]);
assert.deepEqual(merge([],[],edited),edited);
assert.equal(JSON.stringify({base,visible,edited}),old);
console.log('PASS: personal recurring boundaries, person isolation, legacy/empty snapshots, actual save snapshot selection, hidden rows and zero amount preservation');
