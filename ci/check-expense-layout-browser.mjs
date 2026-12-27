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
const isStage=html.includes('const AI_PROXY_URL="https://staging-ai-disabled.invalid/forbidden"');
const render=(theme,item,kind)=>{
 const context=vm.createContext({item,kind,AI_PROXY_URL:isStage?"https://staging-ai-disabled.invalid/forbidden":"https://synthetic.invalid",QM:{createPortal:tree=>tree},document:{body:{}},u:{jsx:node,jsxs:node},A:{Fragment:'fragment',useState:v=>[typeof v==='function'?v():v,()=>{}],useRef:v=>({current:v})},
 se:x=>'¥'+Number(x).toLocaleString('ja-JP'),tkReceiptDelta:receipt.receiptDelta,tkReceiptAdjustmentName:receipt.RECEIPT_ADJUSTMENT_NAME,
 tkAllocateAdjustment:split.allocateAdjustment,tkComputeShares:split.computeShares,tkPercentageFields:split.percentageFields});
 const result=vm.runInContext(themes+'let h='+theme+';const jt=()=>"#7655cb",'+css+';'+categories+';const '+methods+'];'+component+
 'JSON.stringify([Jd(),(kind==="joint"?Ede:cN)({item,person:kind,month:"2026-12",master:{savings:[{name:"老後資金",total:100}]},allStoreNames:[],onSave:()=>{},onClose:()=>{}})])',context);
 return JSON.parse(result);
};
const cases=['jn','Jue'].flatMap(theme=>[null,fixture].flatMap(item=>['joint','tocchan','sae'].map(kind=>({theme,item,kind,tree:render(theme,item,kind)}))));
const flatten=node=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(flatten):[node,...flatten(node.props?.children)];
for(const {tree,kind} of cases){
 const dom=flatten(tree);
 const notice=dom.find(n=>n.props?.className==='tk-ai-category-status');
 assert.equal(!!notice,isStage);
 if(notice){assert.equal(notice.props.role,'status');assert.match(notice.props.children,/検証環境ではAI分類提案は無効/);}
 for(const cl of ['tk-expense-sheet','tk-expense-header','tk-expense-scroll','tk-store-tools','tk-store-field','tk-expense-item-row','tk-item-index','tk-item-name','tk-item-amount','tk-item-tax','tk-expense-footer'])assert(dom.some(n=>(n.props?.className||'').split(' ').includes(cl)),kind+' '+cl);
 assert.equal(dom.some(n=>n.tag==='button'&&n.props.children==='個別指定'),kind==='joint');
 assert.equal(dom.some(n=>n.tag==='button'&&n.props.children==='共同クレカ（三井住友）'),kind==='joint');
 assert.equal(dom.some(n=>n.tag==='button'&&n.props.children==='クレカ'),kind!=='joint');
 const commonLabels=['店名・用途','AIカテゴリ提案','レシート写真','ファイルを選択（電子領収書・PDF可）','ICカード','品目1 名称','品目1 金額','取引日','レシート税込支払総額','閉じる'];
 for(const label of commonLabels)assert(dom.some(n=>n.props?.['aria-label']===label),kind+' '+label);
}
assert(cases.every(c=>JSON.stringify(c.tree).includes('tk-expense-footer')));
if(!playwright){console.log('PASS: common joint/personal expense renderer, both people, add/edit, labels and scope-only controls');process.exit(0);}
const {chromium}=await import(pathToFileURL(playwright).href);
const browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--no-proxy-server']});
try{
 const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',route=>route.abort());
 const page=await context.newPage();
 await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>');
 const commonDimensions=new Map();
 for(const {theme,item,kind,tree} of cases){
  await page.evaluate(tree=>{
   const unitless=new Set(['flex','flexGrow','flexShrink','fontWeight','opacity','zIndex','lineHeight','order']);
   function dom(v){
    if(v==null||typeof v==='boolean')return document.createDocumentFragment();
    if(Array.isArray(v)){const f=document.createDocumentFragment();v.forEach(x=>f.append(dom(x)));return f;}
    if(typeof v!=='object')return document.createTextNode(String(v));
    const el=v.tag==='fragment'?document.createDocumentFragment():document.createElement(v.tag);
    for(const [key,val] of Object.entries(v.props)){
     if(val==null||key==='children'||key==='ref'||key.startsWith('on'))continue;
     if(key==='style')for(const [k,x] of Object.entries(val))el.style[k]=typeof x==='number'&&x!==0&&!unitless.has(k)?x+'px':String(x);
     else if(key==='className')el.className=val;
     else if(key==='disabled'){el.disabled=val;}
     else if(key==='value'){el.value=val;}
     else el.setAttribute(key,String(val));
    }
    el.append(dom(v.props.children));return el;
   }
   document.body.replaceChildren(dom(tree));
  },tree);
  for(const [width,height] of [[320,700],[360,800],[390,844],[412,915],[720,850],[768,1024],[1366,768],[360,400]]){
   await page.setViewportSize({width,height});
   const metrics=await page.evaluate(()=>{
    const sheet=document.querySelector('.tk-expense-sheet'),area=sheet.querySelector('.tk-expense-scroll'),footer=sheet.querySelector('.tk-expense-footer button');
    area.scrollTop=0;const box=sheet.getBoundingClientRect(),save=footer.getBoundingClientRect(),start=area.scrollTop;
    const common=[...sheet.querySelectorAll('.tk-store-field input,.tk-store-tools>button,.tk-item-name,.tk-item-amount input,.tk-item-tax button,.tk-expense-footer button')].map(e=>{const b=e.getBoundingClientRect();return [b.width,b.height]});
    const fields=[...area.querySelectorAll('.tk-item-name,.tk-item-amount input,.tk-item-tax button,.tk-store-field input,.tk-store-tools>button')];
    const outside=fields.filter(e=>{const b=e.getBoundingClientRect();return b.left<box.left-1||b.right>box.right+1||b.width<24||b.height<39;}).map(e=>e.getAttribute('aria-label')||e.textContent||e.className);
    area.scrollTop=area.scrollHeight;const after=footer.getBoundingClientRect();
    const last=area.querySelector('input[aria-label="レシート税込支払総額"]').getBoundingClientRect(),scroll=area.getBoundingClientRect();
    return {width:box.width,height:box.height,top:box.top,overflow:area.scrollWidth-area.clientWidth,save:save.bottom<=innerHeight+1&&save.top>=0&&save.height>=48,stable:Math.abs(save.top-after.top)<1,last:last.top>=scroll.top-1&&last.bottom<=scroll.bottom+1,outside,common,needsScroll:area.scrollHeight>area.clientHeight+1,scrollable:area.scrollTop>start};
   });
   const group=theme+' '+(item?'edit':'add')+' '+width+'x'+height;
   const label=kind+' '+group;
   if(kind==='joint')commonDimensions.set(group,[...metrics.common,[metrics.width,metrics.height]]);
   else{const reference=commonDimensions.get(group);const actual=[...metrics.common,[metrics.width,metrics.height]];assert.equal(reference.length,actual.length,label+' common field count');assert(reference.every((pair,i)=>pair.every((v,j)=>Math.abs(v-actual[i][j])<=1)),label+' common control dimensions '+JSON.stringify({expected:reference,actual}));}
   assert(metrics.width<=Math.min(740,width)+1&&metrics.top>=0,label+' sheet '+JSON.stringify(metrics));
   assert(metrics.overflow<=1&&metrics.save&&metrics.stable&&metrics.last&&metrics.outside.length===0&&(!metrics.needsScroll||metrics.scrollable)&&(height!==400||metrics.scrollable),label+' '+JSON.stringify(metrics));
  }
 }
 console.log('PASS: shared joint/personal expense DOM/CSS, 96 cases, matching control dimensions, fixed footer and scroll');
}finally{await browser.close();}
