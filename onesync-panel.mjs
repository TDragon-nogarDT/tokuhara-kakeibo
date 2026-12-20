// UI and scheduler for the existing authenticated household app. No Microsoft/Graph calls.
// Never store raw recovery codes, financial data, or cloud credentials in UI preferences.
import {createOneSyncController} from './onesync-controller.mjs';
import {FOLDER_NAME} from './onesync-crypto.mjs';

export function createOneSyncRuntime({getProjectId,requireSession,getSnapshot,win=window,doc=document,controllerFactory=createOneSyncController}){
 const getScope=()=>{try{
  const project=getProjectId(),environment=project==='tokuhara-kakeibo-staging'?'staging':project==='tokuhara-kakeibo'?'production':null;
  return environment?environment+':'+requireSession():null;
 }catch{return null}};
 const isActive=()=>doc.visibilityState==='visible';
 const available=()=>!!(win.isSecureContext&&win.crypto?.subtle&&win.indexedDB&&typeof win.showDirectoryPicker==='function');
 const controller=()=>controllerFactory({getScope,isActive,assertSession:scope=>{if(getScope()!==scope)throw Error('SESSION_CHANGED')},getSnapshot});
 let busy=null,started=false,timer=null;
 const supported=()=>available()&&isActive()&&!!getScope();
 const tick=()=>{
  if(!supported()||win.navigator.onLine===false)return Promise.resolve({status:'not-ready'});
  if(busy)return busy;
  busy=(async()=>{try{
   const c=controller(),status=await c.status();
   if(!status.enabled)return {status:status.configured?'disabled':'setup-required'};
   if(status.jobStatus!=='not-attempted')return {status:'skipped'};
   return await c.runIfDue({enabled:true});
  }catch{return {status:'unavailable'}}finally{busy=null}})();
  return busy;
 };
 return {getScope,available,supported,controller,tick,start(){
  if(started)return;started=true;
  doc.addEventListener('visibilitychange',tick);win.addEventListener('online',tick);
  timer=win.setInterval(tick,60_000);void tick();
 },stop(){if(!started)return;started=false;doc.removeEventListener('visibilitychange',tick);win.removeEventListener('online',tick);win.clearInterval(timer)}};
}

const statusNames={'not-attempted':'本日未保存','claimed':'実行中または中断・要確認','local-verified':'本日の端末保存・復号照合済み','review':'要確認（本日は自動再試行しません）'};
const errorText=err=>{
 const code=String(err?.message||'');
 if(err?.name==='AbortError')return '操作をキャンセルしました。';
 if(code.includes('WRONG_BACKUP_FOLDER'))return '指定された専用フォルダを選択してください。';
 if(code.includes('RECOVERY_CONFIRMATION'))return '復旧コードが一致していません。';
 if(code.includes('DECRYPTION_FAILED'))return '復旧コードが違うか、ファイルが破損しています。';
 if(code.includes('BACKUP_SCOPE'))return 'この環境・アカウント用のバックアップではありません。';
 if(code.includes('FOLDER_PERMISSION'))return 'フォルダへのアクセスを許可してください。';
 if(code.includes('SETUP_EXISTS'))return '既に設定されています。復旧キーは上書きしません。';
 return '操作を完了できませんでした。認証・画面表示・フォルダの権限を確認してください。';
};

export function createOneSyncPanel(React,runtime){
 const e=React.createElement;
 return function OneSyncPanel({onRestore,onClose}){
  const [status,setStatus]=React.useState(null),[access,setAccess]=React.useState(null),[enroll,setEnroll]=React.useState(null),
   [code,setCode]=React.useState(''),[opt,setOpt]=React.useState(false),[folder,setFolder]=React.useState(null),
   [file,setFile]=React.useState(null),[restoreCode,setRestoreCode]=React.useState(''),[busy,setBusy]=React.useState(false),[message,setMessage]=React.useState('');
  const life=React.useRef({active:true,task:false,enroll:null,scope:runtime.getScope()});
  const valid=()=>life.current.active&&runtime.getScope()===life.current.scope;
  const resetEnrollment=()=>{life.current.enroll?.cancel();life.current.enroll=null;setEnroll(null);setCode('');setOpt(false);setFolder(null)};
  const refresh=async()=>{const c=runtime.controller(),s=await c.status(),a=s.configured?await c.folderAccess():null;if(valid()){setStatus(s);setAccess(a)}};
  React.useEffect(()=>{
   life.current.active=true;const check=()=>{if(!valid()){life.current.enroll?.cancel();onClose?.();return}if(document.visibilityState==='visible'&&!life.current.task)refresh().catch(()=>{})};
   if(runtime.available())refresh().catch(()=>{if(valid())setMessage('認証状態または端末の保存機能を確認してください。')});
   document.addEventListener('visibilitychange',check);const timer=setInterval(check,5000);
   return()=>{life.current.active=false;life.current.enroll?.cancel();document.removeEventListener('visibilitychange',check);clearInterval(timer)};
  },[]);
  const act=fn=>async()=>{if(life.current.task||!valid())return;life.current.task=true;setBusy(true);setMessage('');
   try{await fn()}catch(err){if(valid())setMessage(errorText(err))}finally{life.current.task=false;if(valid())setBusy(false)}
  };
  const btn=(label,fn,disabled=false)=>e('button',{type:'button',disabled:busy||disabled,onClick:fn,style:{padding:'10px 13px',borderRadius:10,border:'1px solid #718099',background:'#27446a',color:'white',fontSize:13,fontWeight:700,opacity:busy||disabled ? .5 : 1}},label);
  const field={display:'block',width:'100%',boxSizing:'border-box',padding:10,border:'1px solid #718099',borderRadius:8,background:'transparent',color:'inherit',fontSize:14};
  const section={display:'grid',gap:9,border:'1px solid #71809977',padding:12,borderRadius:12};
  const supported=runtime.available();
  // Recovery is also available on browsers that can decrypt but do not support directory handles.
  const canRestore=typeof crypto!=='undefined'&&!!crypto.subtle;
  return e('div',{style:{overflowY:'auto',minHeight:0,display:'grid',gap:12,paddingBottom:8,fontSize:13,lineHeight:1.6},'aria-label':'OneDriveバックアップ'},
   e('strong',{style:{fontSize:16}},'OneDrive 暗号化バックアップ'),
   e('div',null,'追加課金なし。アプリを開いている間（オンライン時）に、1日1回、暗号化ファイルを端末へ保存します。アプリを閉じている間は保存されません。'),
   !supported&&e('div',{role:'status'},'このブラウザではフォルダへの直接保存に対応していません。対応するChrome等で設定してください。'),
   supported&&e('section',{style:section},
    e('strong',null,'自動バックアップ設定'),
    status?e('div',null,status.configured?(status.enabled?'有効':'停止中'):'未設定'):e('div',null,'設定を確認中…'),
    status?.configured&&e('div',null,'専用フォルダ：内部ストレージ / ',FOLDER_NAME,e('br'),'OneSync：アップロードのみ（OneDriveへの転送はOneSyncで確認）'),
    status?.configured&&e('div',null,'最終端末保存日：',status.lastVerifiedSlot||'未確認',e('br'),statusNames[status.jobStatus]||'未確認',e('br'),'OneDrive到達：未確認'),
    status?.configured&&access?.permission!=='granted'&&e('div',null,'フォルダ権限が必要です。',btn('アクセスを許可',act(async()=>{const permission=await access.request();await refresh();if(valid())setMessage(permission==='granted'?'アクセスを許可しました。':'フォルダのアクセス権限が必要です。');if(permission==='granted'&&status.enabled)void runtime.tick()}),!access)),
    status?.configured&&btn(status.enabled?'自動保存を停止':'自動保存を再開',act(async()=>{await runtime.controller().setEnabled(!status.enabled);await refresh();if(!status.enabled)void runtime.tick()})),
    status?.configured&&status.enabled&&btn('本日の保存を確認・実行',act(async()=>{const r=await runtime.tick();if(valid())setMessage(r.reason==='free-sync-size-limit'?'暗号化ファイルが10 MBを超えたため保存を中止しました。':r.status==='local-verified'?'端末保存・復号照合済み。OneDrive到達は未確認です。':r.status==='skipped'?'本日の状態を確認しました。':r.status==='setup-required'?'フォルダのアクセス権限を確認してください。':'処理結果を確認してください。');await refresh()})),
    status&&!status.configured&&!enroll&&btn('初期設定を開始',act(async()=>{const x=await runtime.controller().beginEnrollment();if(!valid()){x.cancel();return}life.current.enroll=x;setEnroll(x)})),
    enroll&&e('div',{style:{display:'grid',gap:10}},
     e('strong',null,'復旧コード（安全な場所に別途保管）'),
     e('div',{style:{overflowWrap:'anywhere',fontFamily:'monospace',padding:8,border:'1px solid #718099',userSelect:'all'}},enroll.recoveryCode),
     e('div',null,'端末を失った際に必要です。このコードはOneDriveやアプリのデータには保存されません。失うと復号できません。'),
     e('label',null,'保管した復旧コードを再入力',e('input',{style:field,type:'password',value:code,autoComplete:'off',spellCheck:false,onChange:x=>setCode(x.target.value)})),
     btn(folder?'専用フォルダ選択済み':'専用フォルダを選択',act(async()=>{const h=await window.showDirectoryPicker({mode:'readwrite',id:'tk-onesync-backup'});if(h.name!==FOLDER_NAME)throw Error('WRONG_BACKUP_FOLDER');if(valid())setFolder(h)})),
     e('small',null,'内部ストレージ直下の「'+FOLDER_NAME+'」を選択してください。同じフォルダをOneSyncのアップロード専用フォルダに設定します。'),
     e('label',null,e('input',{type:'checkbox',checked:opt,onChange:x=>setOpt(x.target.checked)}),'復旧コードを保管し、端末での自動保存を有効にする'),
     btn('設定を保存',act(async()=>{await enroll.confirm({reenteredCode:code,handle:folder,explicitOptIn:opt});if(!valid())return;resetEnrollment();await refresh();setMessage('設定しました。OneSyncのフォルダ設定を確認してください。');void runtime.tick()}),!folder||!opt||!code),
     btn('設定を中止',resetEnrollment)
    )
   ),
   canRestore&&e('section',{style:section},
    e('strong',null,'暗号化バックアップから復元'),
    e('div',null,'OneDriveから端末に取得した .tkb ファイルと復旧コードを指定します。復号して既存の復元画面へ渡すだけで、この時点では家計データを書き換えません。'),
    e('input',{type:'file',accept:'.tkb',onChange:x=>setFile(x.target.files?.[0]||null),style:field}),
    e('label',null,'復旧コード',e('input',{type:'password',value:restoreCode,autoComplete:'off',spellCheck:false,onChange:x=>setRestoreCode(x.target.value),style:field})),
    btn('復号して復元プレビューへ',act(async()=>{try{const result=await runtime.controller().inspectRestore({file,recoveryCode:restoreCode});if(valid())onRestore(result.snapshot)}finally{if(valid())setRestoreCode('')}}),!file||!restoreCode)
   ),
   message&&e('div',{role:'status','aria-live':'polite'},message)
  );
 };
}
