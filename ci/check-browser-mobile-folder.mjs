// Synthetic-only browser smoke page. Never add to production deploy assets.
import {createRecoveryMaterial,unsealLocalBackup} from './browser-local-backup.mjs';
import {prepareMobileBackup,mobileBackupHandoff} from './browser-mobile-backup.mjs';
import {tkRestoreDeepEqual} from '../backup-integrity.mjs';
const $=id=>document.getElementById(id);
const prepare=$('prepare'),download=$('download'),restore=$('restore');
let state=null,active=true;
window.addEventListener('pagehide',()=>{active=false;state=null});
prepare.addEventListener('click',async()=>{
 prepare.disabled=true;
 try{
  const {key}=await createRecoveryMaterial();
  const snapshot={schemaVersion:1,_version:2,_date:new Date().toISOString(),
   'tokuhara-master-v2':JSON.stringify({fixedExpenses:[],subscriptions:[],savings:[]}),
   'tokuhara-month-2026-12-v2':JSON.stringify({variableExpenses:[{name:'synthetic-only'}]})};
  const assertSession=()=>{if(!active)throw Error('PAGE_CLOSED')};
  const prepared=await prepareMobileBackup({getSnapshot:async()=>snapshot,assertSession,key});
  if(!active||!prepared.syncCandidateSizeOk)throw Error('PREPARATION_FAILED');
  const handoff=mobileBackupHandoff({prepared,assertCurrentSession:()=>active});
  state={prepared,key,snapshot,handoff};
  $('summary').textContent=prepared.file.name+' / '+prepared.file.size+' B / SHA-256: '+prepared.sha256;
  download.disabled=false;
 }catch{$('summary').textContent='生成に失敗しました。再試行してください。';prepare.disabled=false}
});
download.addEventListener('click',()=>{
 if(!state)return;
 try{
  const result=state.handoff.download();
  download.disabled=true;
  restore.disabled=false;
  $('handoff').textContent=result.status==='download-unverified'?'ダウンロード開始（端末保存・クラウド到達は未確認）':'保存結果不明。自動再試行しません。';
 }catch{$('handoff').textContent='保存操作に失敗しました。ページを開き直し、合成ファイルを再生成してください。';download.disabled=true}
});
restore.addEventListener('change',async()=>{
 const s=state,file=restore.files?.[0]; if(!s||!file||!active)return;
 restore.disabled=true;
 $('result').textContent='照合中…';
 try{
  if(file.name!==s.prepared.file.name||file.size!==s.prepared.file.size)throw Error('WRONG_TEST_FILE');
  const recovered=await unsealLocalBackup(new Uint8Array(await file.arrayBuffer()),s.key,{expectedId:s.prepared.id,expectedHash:s.prepared.sha256});
  if(!active||state!==s||!tkRestoreDeepEqual(s.snapshot,recovered))throw Error('VERIFY_FAILED');
  $('result').textContent='合格：SHA-256・復号内容ともに一致（取得元は別途確認）';
 }catch{$('result').textContent='不合格：生成した合成ファイルと一致しません。家計データの復元は実行していません。'}
 finally{restore.value='';restore.disabled=false}
});
