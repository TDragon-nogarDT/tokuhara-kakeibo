// Synthetic regression cases for the shipped asset analysis module.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const {monthlyAssetSummary,analyzeAssetChanges,analyzeLinkedSavingsGoals,enteredBalance}=await import(pathToFileURL(path.resolve(root,'asset-phase2b.mjs')).href);
const month='2026-12',opts={todayMonth:month};
const master={accounts:[
 {id:'a',name:'預金',kind:'asset',type:'deposit',owner:'shared',startMonth:'2026-01'},
 {id:'l',name:'負債',kind:'liability',type:'autoLoan',owner:'shared',startMonth:'2026-01'},
 {id:'ended',name:'終了',kind:'asset',type:'deposit',owner:'shared',endMonth:month},
 {id:'future',name:'未来',kind:'asset',type:'deposit',owner:'shared',startMonth:'2027-01'}
]};
const snapshots={'2026-11':{month:'2026-11',balances:{a:1000,l:600,ended:0}},[month]:{month,balances:{a:1600,l:400}}};
const before=JSON.stringify({master,snapshots});
const now=monthlyAssetSummary(master,snapshots[month],month,opts);
assert.equal(now.status,'complete');assert.equal(now.assetTotal,1600);assert.equal(now.liabilityTotal,400);assert.equal(now.netWorth,1200);assert.equal(now.activeCount,2);
const change=analyzeAssetChanges(master,snapshots,month,{...opts,trendMonths:2});
assert.equal(change.netChange,800);assert.equal(change.assetChange,600);assert.equal(change.liabilityChange,-200);
assert.equal(change.byType.find(x=>x.key==='deposit').comparisonStatus,'scope_changed');
assert.equal(change.byType.find(x=>x.key==='deposit').change,null);
const missing=monthlyAssetSummary(master,{month,balances:{a:1600}},month,opts);
assert.equal(missing.status,'incomplete');assert.equal(missing.netWorth,null);assert.equal(missing.liabilityTotal,null);
assert.equal(monthlyAssetSummary(master,{month,balances:{a:0,l:0}},month,opts).netWorth,0);
assert.equal(monthlyAssetSummary(master,{month:'2026-11',balances:{a:1600,l:400}},month,opts).status,'invalid_snapshot');
assert.equal(monthlyAssetSummary(master,snapshots[month],'2027-01',opts).status,'future');
assert.equal(enteredBalance({a:0},'a'),0);assert.equal(enteredBalance({a:''},'a'),null);assert.equal(enteredBalance({},'a'),null);
assert.throws(()=>monthlyAssetSummary({accounts:[master.accounts[0],master.accounts[0]]},snapshots[month],month,opts),/重複/);
const g={id:'g',name:'目標',goal:2000,total:100,progressSource:'asset',linkedAssetAccountIds:['a']};
const goal=analyzeLinkedSavingsGoals([g],master,snapshots,month,opts).goals[0];
assert.equal(goal.status,'ready');assert.equal(goal.balance,1600);assert.equal(goal.remaining,400);assert.equal(goal.etaMonths,4);
const duplicate=analyzeLinkedSavingsGoals([g,{...g,id:'g2'}],master,snapshots,month,opts);
assert(duplicate.hasDuplicateLinks);assert(duplicate.goals.every(x=>x.status==='duplicate_link'&&x.balance===null));
assert.equal(analyzeLinkedSavingsGoals([{...g,linkedAssetAccountIds:['l']}],master,snapshots,month,opts).goals[0].status,'invalid_link');
assert.equal(JSON.stringify({master,snapshots}),before);
console.log('PASS: shipped asset module: zero versus missing, active periods, month changes, scope changes, goal links and no input mutation');
assert.deepEqual(change.scope,{changed:true,addedCount:0,removedCount:1,matchedCount:2,matchedNetChange:800});
const withNew={accounts:[...master.accounts,{id:'new',name:'新設',kind:'asset',startMonth:month}]};
const bothMonths={'2026-11':{balances:{a:1000,l:600,ended:500}},[month]:{balances:{a:1600,l:400,new:4000}}};
const scoped=analyzeAssetChanges(withNew,bothMonths,month,opts);
assert.equal(scoped.netChange,4300);
assert.deepEqual(scoped.scope,{changed:true,addedCount:1,removedCount:1,matchedCount:2,matchedNetChange:800});
assert.equal(analyzeAssetChanges(withNew,{...bothMonths,[month]:{balances:{a:1600,new:4000}}},month,opts).scope.matchedNetChange,null);
assert.equal(analyzeAssetChanges(withNew,{...bothMonths,[month]:{balances:{a:1600,l:400}}},month,opts).scope.matchedNetChange,800);
assert.equal(analyzeAssetChanges(withNew,bothMonths,'2027-01',opts).scope,null);
assert.equal(analyzeAssetChanges({accounts:withNew.accounts.filter(a=>['new','ended'].includes(a.id))},bothMonths,month,opts).scope.matchedNetChange,null);
assert.equal(analyzeAssetChanges({accounts:[master.accounts[0]]},{'2026-11':{balances:{a:0}},[month]:{balances:{a:0}}},month,opts).scope.matchedNetChange,0);
console.log('PASS: common-account scope distinguishes new/ended accounts, liabilities, missing and zero balances');
