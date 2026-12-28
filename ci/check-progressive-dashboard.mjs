// Verify actual root personal read gate and initial dashboard rendering with synthetic records.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
const html=fs.readFileSync(path.join(process.argv[2]||'.','index.html'),'utf8');
const month='2026-12',key='personal_'+month+'_',old={income:100,expenses:[]};
const a=html.indexOf('_=async F=>{\n const seq=++tkPersonalLoadSeq.current'),b=html.indexOf(',E=async(month,person,next',a),c=html.indexOf(',w=async(person',b);
assert(a>=0&&b>a&&c>b);
function setup({offline=false,tagged=false,missing=false,invalid=false,reconnect=false}={}){
 let attempts=0;
 const ctx=vm.createContext({navigator:{onLine:!offline},tkPersonalLoadSeq:{current:0},tkPersonalLoadedMonth:{current:null},tkPersonalWriteMonth:{current:null},tkPersonalBusy:{current:false},C:month,b:false,x:(m,p)=>key+p,
 m(){},v:x=>{ctx.visible=x},Yr(){},console:{error(){}},tkAssertMaster(){},tkWithMonthLock:async()=>{attempts++;return true;},
 Dt:async k=>{if(reconnect)ctx.navigator.onLine=true;if(missing&&k.endsWith('sae'))return null;return {value:invalid?'{}':JSON.stringify(old),offline:tagged}}});
 vm.runInContext('const '+html.slice(a,c)+';',ctx);
 const run=expr=>vm.runInContext(expr,ctx);
 return {ctx,run,attempts:()=>attempts};
}
const good=setup();await good.run('_("2026-12")');assert.equal(good.ctx.tkPersonalWriteMonth.current,month);assert.equal(good.ctx.visible.tocchan.income,100);
for(const opts of [{offline:true},{offline:true,reconnect:true},{tagged:true},{tagged:true,missing:true},{invalid:true}]){
 const t=setup(opts);await t.run('_("2026-12")');assert.equal(t.ctx.tkPersonalWriteMonth.current,null);assert.equal(await t.run('E(C,"tocchan",{expenses:[]})'),false);assert.equal(t.attempts(),0);
 if(opts.missing||opts.invalid)assert.equal(t.ctx.tkPersonalLoadedMonth.current,null);
 else assert.equal(t.ctx.tkPersonalLoadedMonth.current,month);
}
const start=html.indexOf('function bde('),end=html.indexOf('const b=r.filter',start);
assert(start>=0&&end>start);
const stub=html.slice(start,end)+'throw Error("complete history render intentionally excluded");}';
const JSX=(tag,props)=>({tag:typeof tag==='function'?tag.name:tag,props}),ctx=vm.createContext({A:{useState:()=>[false,()=>{}]},u:{jsx:JSX,jsxs:JSX},h:{t3:'#888',purpleLight:'#aaa'},eN:()=>month,Dl:(_m,r)=>({selected:r}),TkFamilyOverview:function TkFamilyOverview(){}});
vm.runInContext(stub,ctx);
const run=props=>{ctx.props=props;return vm.runInContext('bde(props)',ctx)};
const selected={variableExpenses:[]},historical={variableExpenses:[{name:'old'}]},base={master:{},month,loading:true,personalLoaded:true,recordedMonths:{[month]:historical},selectedRecord:selected};
const partial=run({...base,selectedMonthKnown:true});
assert.equal(partial.props.children[0].tag,'TkFamilyOverview');
assert.equal(partial.props.children[0].props.totals.selected,selected);
assert.equal(partial.props.children[1].props.role,'status');
assert.equal(run({...base,selectedMonthKnown:false}).props.children[0],false);
assert.equal(run({...base,selectedRecord:null,selectedMonthKnown:true}).props.children[0].props.totals,null);
console.log('PASS: selected-month dashboard independent of incomplete history; stale record never used; personal verified-read guard blocks offline/reconnect/malformed writes');
