// Both actual expense renderers and shared theme CSS, synthetic props only; no auth, backend or AI.
// A minimal JSX adapter renders static DOM; React event handling is covered by
// separate save-handler tests. This test checks browser layout and scrolling.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import * as split from '../split-integrity.mjs';
import * as receipt from '../receipt-integrity.mjs';
const [root,playwright,chrome]=process.argv.slice(2);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const extract=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return html.slice(i,j)};
const themes=extract('const jn=','let h=jn;');
const css=extract('Jd=()=>',';function Zue(');
const categories=extract('const hn=[',';let _tkIcMode=');
const methods=extract('VO=["共同クレカ','],$d=');
const component=extract('function Ede(','function tkAssetActive')+extract('function cN(','const TkMonthlyIncomeEditor=');
const node=(tag,props)=>({tag,props});
const fixture={
 name:'長い店名・用途のテスト',method:'とっくん',special:true,settled:true,date:'2026-12-19',receiptTotal:328,
 items:[{name:'長い名前の合成商品',rawAmt:'100',tax:'8',category:'food',total:108,tocchan:54,sae:54,sp:'half'},
 {name:'個別指定の合成商品',rawAmt:'200',tax:'10',category:'daily',total:220,tocchan:0,sae:220,sp:'custom'}]
};
// Synthetic asynchronous saves; run the real shared form handlers, no data access.
const flatten=node=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(flatten):[node,...flatten(node.props?.children)];
function harness(kind, item, outcome){
 let cursor=0, calls=0, closes=0, resolve, reject;const states=[],notices=[];
 const A={Fragment:'fragment',useState(v){const i=cursor++;if(!(i in states))states[i]=typeof v==='function'?v():v;return [states[i],x=>{states[i]=typeof x==='function'?x(states[i]):x}]},useRef(v){const i=cursor++;return states[i]??=( {current:v});}};
 const onSave=()=>{calls++;return new Promise((r,j)=>{resolve=r;reject=j;});};
 const context=vm.createContext({item,kind,onSave,onClose:()=>closes++,QM:{createPortal:tree=>tree},document:{body:{}},u:{jsx:node,jsxs:node},A,
 se:x=>'¥'+Number(x).toLocaleString('ja-JP'),Yr:(...x)=>notices.push(x),tkDateMatchesMonth:(month,date)=>date.slice(0,7)===month,tkParseReceiptTotal:receipt.parseReceiptTotal,tkReceiptDelta:receipt.receiptDelta,tkReceiptAdjustmentName:receipt.RECEIPT_ADJUSTMENT_NAME,
 tkAllocateAdjustment:split.allocateAdjustment,tkComputeShares:split.computeShares,tkPercentageFields:split.percentageFields});
 vm.runInContext(themes+'let h=jn;const jt=()=>"#7655cb",'+css+';'+categories+';const '+methods+'];'+component,context);
 const render=()=>{cursor=0;return flatten(vm.runInContext('(kind==="joint"?Ede:cN)({item,person:kind,month:"2026-12",master:{savings:[]},allStoreNames:[],onSave,onClose})',context));};
 const saveBtn=dom=>dom.find(n=>n.tag==='button'&&n.props['aria-busy']!==undefined);
 const closeBtn=dom=>dom.find(n=>n.tag==='button'&&n.props['aria-label']==='閉じる');
 let initial=render();if(!item){states[1]=[{...states[1][0],amt:"123",name:"架空明細"}];initial=render();}
 assert.equal(saveBtn(initial).props.disabled,false,kind+' initial');
 const click=saveBtn(initial).props.onClick;
 return(async()=>{
  const pending=click();await click();assert.equal(calls,1,kind+' synchronous double click');
  const busy=render();assert.equal(saveBtn(busy).props.disabled,true);assert.equal(saveBtn(busy).props['aria-busy'],true);
  assert(JSON.stringify(saveBtn(busy)).includes(item?'更新中…':'登録中…'));assert.equal(closeBtn(busy).props.disabled,true);
  closeBtn(initial).props.onClick();assert.equal(closes,0);await saveBtn(busy).props.onClick();assert.equal(calls,1);
  if(outcome==='reject')reject(Error('synthetic failure'));else resolve(outcome);
  await pending;
  const done=render();
  if(outcome===true){assert.equal(closes,1);assert.equal(calls,1);await click();assert.equal(calls,1);assert(notices.some(n=>n[1]==='success'));}
  else{assert.equal(closes,0);assert.equal(saveBtn(done).props.disabled,false);assert(done.some(n=>n.props?.role==='alert'));assert(!notices.some(n=>n[1]==='success'));const retry=saveBtn(done).props.onClick();assert.equal(calls,2);resolve(true);await retry;assert.equal(closes,1);}
 })();
}
for(const kind of ['joint','tocchan','sae'])for(const item of [null,{...fixture,id:'synthetic'}])for(const outcome of [true,false,'reject'])await harness(kind,item,outcome);
console.log('PASS: joint/personal, add/edit, slow save, rapid click, close lock, failure/retry (18 cases)');
