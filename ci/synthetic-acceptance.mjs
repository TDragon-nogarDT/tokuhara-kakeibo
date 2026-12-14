// Entirely invented acceptance inputs. Not a Firebase backup or an import tool.
// No credentials, production data, network, storage or current household settings.
export function syntheticAcceptance(){
 const month='2026-12',prior='2026-11';
 const fixedExpenses=[{id:'test-fixed',name:'検証用固定費',total:10000,tocchan:5000,sae:5000,method:'共同口座（住信SBI）',due:'毎月1日'}];
 const subscriptions=[];
 const savings=[{id:'test-goal',name:'検証用貯蓄',total:2000,tocchan:1000,sae:1000}];
 const recurring={id:'test-recurring',name:'検証用定期費',total:1000,category:'other',method:'クレカ'};
 const master={advanceTransfer:10000,advanceTransferDay:1,fixedExpenses,subscriptions,savings,budgets:{food:10000,other:10000},personalRecurring:{tocchan:[recurring],sae:[]},_personalRecurringStartMonths:{tocchan:{'test-recurring':month},sae:{}},_personalRecurringEndMonths:{tocchan:{},sae:{}}};
 const rows=[
  {id:'test-joint',name:'検証用共同費',category:'food',total:3000,rawAmt:'3000',tocchan:1500,sae:1500,method:'共同口座（住信SBI）',date:month+'-01',tax:'inc',isIncome:false,settled:false,special:false},
  {id:'test-paid',name:'検証用個人立替',category:'food',total:800,rawAmt:'800',tocchan:400,sae:400,method:'とっくん',date:month+'-02',tax:'inc',isIncome:false,settled:false,special:false}
 ];
 const joint={fixedOverrides:{},variableExpenses:rows};
 const personalA={income:120000,bonus:10000,grossIncome:150000,grossBonus:12000,expenses:[{id:'test-personal',name:'検証用個人費',total:500,rawAmt:'500',category:'other',tax:'inc',date:month+'-03',method:'クレカ',isIncome:false,special:false}]};
 const personalB={income:100000,bonus:0,grossIncome:130000,grossBonus:0,expenses:[]};
 const assets={accounts:[{id:'test-deposit',name:'検証用預金',kind:'asset',type:'deposit',owner:'shared',startMonth:prior},{id:'test-loan',name:'検証用負債',kind:'liability',type:'autoLoan',owner:'shared',startMonth:prior}]};
 const snapshots={[prior]:{month:prior,balances:{'test-deposit':50000,'test-loan':20000}},[month]:{month,balances:{'test-deposit':60000,'test-loan':18000}}};
 const data=Object.fromEntries(Object.entries({'tokuhara-master-v2':master,['tokuhara-month-'+month+'-v2']:joint,['tokuhara-month-'+prior+'-v2']:{fixedOverrides:{},variableExpenses:[]},['personal_'+month+'_tocchan']:personalA,['personal_'+month+'_sae']:personalB,'tokuhara-asset-master-v1':assets,['tokuhara-asset-'+month+'-v1']:snapshots[month],['tokuhara-asset-'+prior+'-v1']:snapshots[prior],'tokuhara-locked-v1':[],'tokuhara-events-v1':[],'tokuhara-addons-advance-donation-v1':{schema:2,advances:[],donations:[],taxReviews:{}},'tokuhara-init-v2':1}).map(([k,v])=>[k,JSON.stringify(v)]));
 return {month,prior,master,joint,personalA,personalB,assets,snapshots,data,expected:{jointVariable:3800,jointExpense:13800,jointGrand:15800,eachBalance:-2500,interPerson:400,grossA:162000,netA:130000,grossB:130000,netB:100000,personalExpenseA:1500,asset:60000,liability:18000,netWorth:42000,netChange:12000}};
}
