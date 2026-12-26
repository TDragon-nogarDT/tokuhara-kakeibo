from pathlib import Path
import sys, re, hashlib, base64
root=Path(sys.argv[1]); p=root/'index.html'; swp=root/'sw.js'
s=p.read_text(); sw=swp.read_text()
old='v2026.12.25.PAYROLL-PDF-RC13'; new='v2026.12.26.PAYROLL-PDF-RC14'
assert f'window.APP_VERSION="{old}"' in s and f'const CACHE_VERSION = "{old}";' in sw
hashes=lambda x: [base64.b64encode(hashlib.sha256(m.encode()).digest()).decode() for m in re.findall(r'<script\b[^>]*>([\s\S]*?)</script\s*>',x)]
old_hashes=hashes(s)
def once(x,a,b):
 assert x.count(a)==1, (a[:100],x.count(a))
 return x.replace(a,b)
def region(x,start,end,edit):
 i=x.index(start); j=x.index(end,i+len(start)); return x[:i]+edit(x[i:j])+x[j:]
# Keep the existing validation and payload calculations, return explicit success only after a completed save.
def joint(x):
 assert x.count('await propOnSave(')==3
 x=x.replace('await propOnSave(', 'if(await propOnSave(')
 anchor='...(propItem?{id:propItem.id}:{})});'
 assert x.count(anchor)==3
 x=x.replace(anchor,'...(propItem?{id:propItem.id}:{})})!==true)return false;')
 x=once(x,'propOnClose();return;}if(valid.length===1)','return true;}if(valid.length===1)')
 return once(x,'}propOnClose();};','}return true;};')
s=region(s,'function Ede(','// Common presentation',joint)
def personal(x):
 x=once(x,'propOnClose();return;}if(valid.length===1)','return true;}if(valid.length===1)')
 x=once(x,'}propOnClose();};','}return true;};')
 assert x.count('setSaveRejected(true);return;')==3
 x=x.replace('setSaveRejected(true);return;','setSaveRejected(true);return false;')
 x=once(x,'⚠ 保存されていません。入力内容はこの画面に残っています。','⚠ 保存結果を確認できませんでした。入力内容はこの画面に残っています。')
 return x
s=region(s,'function cN(','const TkMonthlyIncomeEditor=',personal)
# The shared UI owns the per-form synchronous latch (not merely an asynchronous React state).
def layout(x):
 x=once(x,'afterReceipt=null}){','''afterReceipt=null}){
const expenseSaveGate=A.useRef(false);
const[expenseSaveStatus,setExpenseSaveStatus]=A.useState("idle");
const saving=expenseSaveStatus==="saving"||expenseSaveStatus==="saved";
const closeExpense=()=>{if(!expenseSaveGate.current)propOnClose();};
const submitExpense=async()=>{
 if(expenseSaveGate.current||!isOk||pl||aiLoad)return;
 expenseSaveGate.current=true;
 setExpenseSaveStatus("saving");
 let committed=false;
 try{
  const result=await doSave();
  if(result===true){
   committed=true;
   setExpenseSaveStatus("saved");
   Yr(propItem?"更新しました":"登録しました","success");
   propOnClose();
  }else setExpenseSaveStatus(result===false?"failed":"idle");
 }catch(error){
  setExpenseSaveStatus("failed");
  Yr(String(error?.message||"保存結果を確認できませんでした。明細を確認してください。"),"warning");
 }finally{
  // Do not release on success: a queued second click before the form unmounts must be ignored.
  if(!committed)expenseSaveGate.current=false;
 }
};''')
 x=once(x,'row.target===row.currentTarget&&propOnClose();','row.target===row.currentTarget&&closeExpense();')
 x=once(x,'className:"tk-expense-header",style:', 'className:"tk-expense-header",inert:saving||undefined,style:')
 x=once(x,'onClick:propOnClose,"aria-label":"閉じる"','onClick:closeExpense,disabled:saving,"aria-label":"閉じる"')
 x=once(x,'className:"tk-expense-scroll",style:', 'className:"tk-expense-scroll",inert:saving||undefined,style:')
 x=once(x,'role:"dialog","aria-modal":true,"aria-label":dialogLabel','role:"dialog","aria-modal":true,"aria-label":dialogLabel')
 old='children:u.jsx("button",{onClick:doSave,disabled:!isOk,className:"press",style:{width:"100%",padding:"14px",background:isOk?saveColor:h.t3,color:"white",border:"none",borderRadius:12,cursor:isOk?"pointer":"default",fontSize:14,fontWeight:800,letterSpacing:.3},children:propItem?"更新する":`追加する（${items.filter(row=>Number(row.amt)>0).length}件）`})'
 new='''children:u.jsxs(A.Fragment,{children:[
 expenseSaveStatus==="failed"&&u.jsx("div",{role:"alert",style:{color:h.warning,fontSize:11,lineHeight:1.5,marginBottom:6},children:"保存結果を確認できませんでした。再操作する前に最新の明細を確認してください。"}),
 u.jsxs("button",{type:"button",onClick:submitExpense,disabled:!isOk||saving||pl||aiLoad,"aria-busy":saving,className:"press",style:{width:"100%",minHeight:48,padding:"14px",background:isOk?saveColor:h.t3,color:"white",border:"none",borderRadius:12,cursor:isOk&&!saving&&!pl&&!aiLoad?"pointer":"default",fontSize:14,fontWeight:800,letterSpacing:.3,display:"flex",alignItems:"center",justifyContent:"center",gap:8,opacity:saving?.8:1},children:[
 saving&&expenseSaveStatus==="saving"&&u.jsx("span",{"aria-hidden":true,style:{display:"inline-block",width:16,height:16,border:"2px solid rgba(255,255,255,.45)",borderTopColor:"white",borderRadius:"50%",animation:"spinGlow 1s linear infinite"}}),
 expenseSaveStatus==="saved"?"保存完了":saving?(propItem?"更新中…":"登録中…"):propItem?"更新する":`追加する（${items.filter(row=>Number(row.amt)>0).length}件）`
 ]}),
 u.jsx("div",{role:"status","aria-live":"polite",style:{fontSize:11,color:h.t2,lineHeight:1.5,textAlign:"center"},children:expenseSaveStatus==="saving"?"完了するまでお待ちください":""})
 ]})'''
 return once(x,old,new)
s=region(s,'function tkExpenseFormLayout(', '\nfunction ',layout)
# Parent callbacks explicitly report success, and shared form owns dismissal.
s=once(s,'onSave:async F=>{await(L?yN(L.id,F):pN(F));H(!1);Y(null);}', 'onSave:async F=>await(L?yN(L.id,F):pN(F))')
s=once(s,'if(ok===false)return;s(next);f(null);c(!1)}catch(err){Yr("定期支出を保存できませんでした: "+String(err.message||err),"warning")}', 'if(ok===false)return false;s(next);return true}catch(err){Yr("定期支出を保存できませんでした: "+String(err.message||err),"warning");return false}')
# All version references (including the guarded release check and import map) move together.
s=s.replace(old,new)
new_hashes=hashes(s)
assert len(old_hashes)==len(new_hashes)==5
for a,b in zip(old_hashes,new_hashes):
 if a!=b:s=once(s,"'sha256-"+a+"'","'sha256-"+b+"'")
old_index=base64.b64encode(hashlib.sha256(p.read_bytes()).digest()).decode()
new_index=base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()
assert sw.count('sha256-'+old_index)==2
sw=sw.replace(old,new).replace('sha256-'+old_index,'sha256-'+new_index)
p.write_text(s);swp.write_text(sw)
print('PASS: shared expense form save guard + release metadata')
# The raw payload handler returns confirmed success; the shared UI now owns closure.
test=root/'ci/check-month-save-outcome.mjs'
t=test.read_text()
t=once(t,'await f.reconcile();await f.save();assert.equal(f.closed(),1);','await f.reconcile();assert.equal(await f.save(),true);assert.equal(f.closed(),0);')
t=once(t,'await edit.save();assert.equal(edit.closed(),1);','assert.equal(await edit.save(),true);assert.equal(edit.closed(),0);')
test.write_text(t)
