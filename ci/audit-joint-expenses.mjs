// Offline only. Never log values, paths, names or transaction identifiers.
import fs from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [mode,arg]=process.argv.slice(2);
const root=mode==='--test'?path.resolve(arg||'.'):path.resolve(import.meta.dirname,'..');
const {tkValidateBackupData}=await import(pathToFileURL(path.join(root,'backup-integrity.mjs')));
function audit({schemaVersion,_version,_date,_autoBackupBefore,...data}){
 assert.equal(schemaVersion,1);
 tkValidateBackupData(data);
 const result={months:0,rows:0,dateIssues:0,duplicateCandidates:0,identicalExceptId:0,differentDetails:0,duplicateIds:0,itemTotalIssues:0,splitIssues:0,incompleteAmounts:0};
 for(const [key,value] of Object.entries(data)){
  if(!key.startsWith('tokuhara-month-'))continue;
  const month=key.slice(15,22),seen=new Map(),ids=new Set();
  result.months++;
  for(const row of JSON.parse(value).variableExpenses){
   result.rows++;
   const {date,name,total,tocchan,sae}=row;
   const day=new Date(date+'T00:00:00Z');
   if(typeof date!=='string'||date.slice(0,7)!==month||!Number.isFinite(+day)||day.toISOString().slice(0,10)!==date)result.dateIssues++;
   if(row.id!=null){
    const key=String(row.id);
    if(ids.has(key))result.duplicateIds++;
    ids.add(key);
   }
   if(Array.isArray(row.items)&&row.items.length&&Number.isFinite(total)&&row.items.every(i=>Number.isFinite(i.total))){
    if(Math.abs(row.items.reduce((s,i)=>s+i.total,0)-total)>1e-7)result.itemTotalIssues++;
   }
   if(name&&date&&Number.isFinite(total)){
    const id=JSON.stringify([date,name,total]);
    const {id:ignored,...details}=row;
    const group=seen.get(id)||[];
    if(group.length){
     result.duplicateCandidates++;
     if(group.some(prev=>isDeepStrictEqual(prev,details)))result.identicalExceptId++;
     else result.differentDetails++;
    }
    group.push(details);
    seen.set(id,group);
   }
   if(![total,tocchan,sae].every(Number.isFinite))result.incompleteAmounts++;
   else if(Math.abs(total-tocchan-sae)>1e-7)result.splitIssues++;
  }
 }
 return result;
}
if(mode==='--test'){
 const row={date:'2024-02-29',name:'fixture',total:11,tocchan:5.5,sae:5.5};
 const fixture={schemaVersion:1,'tokuhara-master-v2':'{"fixedExpenses":[],"subscriptions":[],"savings":[]}',
 'tokuhara-month-2024-02-v2':JSON.stringify({variableExpenses:[row,row,{...row,date:'2023-02-15',sae:0},{...row,date:'2024-02-30',total:null}]})};
 assert.deepEqual(audit(fixture),{months:1,rows:4,dateIssues:2,duplicateCandidates:1,identicalExceptId:1,differentDetails:0,duplicateIds:0,itemTotalIssues:0,splitIssues:1,incompleteAmounts:1});
 const other=audit({...fixture,'tokuhara-month-2024-02-v2':JSON.stringify({variableExpenses:[
  {...row,id:1},{...row,id:2},{...row,id:'2',items:[{total:10}]},{...row,id:4,items:[{total:10}]}
 ]})});
 assert.deepEqual([other.identicalExceptId,other.differentDetails,other.duplicateIds,other.itemTotalIssues],[2,1,1,2]);
 assert.throws(()=>audit({...fixture,_addonBackupStatus:'incomplete'}));
 console.log('PASS: offline joint expense audit, leap date, wrong year, duplicate, split and missing amount');
}else if(mode==='--file'&&arg){
 try{console.log(JSON.stringify(audit(JSON.parse(fs.readFileSync(arg,'utf8')))))}
 catch{console.error('Input unreadable or invalid. No report generated.');process.exitCode=2}
}else{console.error('Use --test ROOT or --file BACKUP');process.exitCode=2}
