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
 let busy=null,started=false,timer=null,epoch=0,notice=null,integrity=null;
 const listeners=new Set();
 const supported=()=>available()&&isActive()&&!!getScope();
 // In-memory text only. Never leak an old account's result to the new one.
 const getHealth=()=>notice&&isActive()&&getScope()===notice.scope?notice.message:null;
 const publish=(scope,message)=>{
  const next=scope&&message&&isActive()&&getScope()===scope?{scope,message}:null;
  if(notice?.scope===next?.scope&&notice?.message===next?.message)return;
  notice=next;for(const listener of [...listeners])try{listener()}catch{/* UI must not block saving */}
 };
 const subscribeHealth=listener=>{listeners.add(listener);return()=>listeners.delete(listener)};
 const tick=()=>{
  const scope=getScope();
  if(!scope||integrity&&integrity.scope!==scope)integrity=null;
  if(!available()||!isActive()||!scope){publish(null,null);return Promise.resolve({status:'not-ready'})}
  if(notice&&notice.scope!==scope)publish(null,null);
  if(busy)return busy;
  const revision=epoch,live=()=>revision===epoch&&isActive()&&getScope()===scope;
  const report=message=>{if(live())publish(scope,message)};
  // Local health is readable offline; scheduled encrypted saving remains online-only.
  busy=Promise.resolve().then(async()=>{let result={status:'not-ready'};try{
   const c=controller();let status=await c.status();
   if(!live())return result;
   const online=win.navigator.onLine!==false;
   if(!status.enabled){integrity=null;report(null);return online?{status:status.configured?'disabled':'setup-required'}:result}
   if(online&&(status.jobStatus==='not-attempted'||status.mode==='download'&&status.retryState==='due')){
    try{result=await c.runIfDue({enabled:true})}catch{result={status:'unavailable'}}
    if(!live())return result;
    // Re-read the journal after the existing single-claim save. Do not report optimistic success.
    status=await c.status();if(!live())return result;
   }else if(online)result={status:'skipped'};
   if(!status.configured||!status.enabled){report(null);return result}
   // A verified record for today's JST slot needs no more saving. Reopening Chrome
   // may reset a folder grant to 'prompt'; that does not undo the recorded save.
   if(todayVerified(status)){
    // One exact encrypted file, once per document/account/JST generation. A new
    // verified write already checked the file; never read it again in that tick.
    if(status.jobStatus==='local-verified'&&status.mode==='folder'&&status.lastVerifiedMethod!=='download'&&typeof c.verifyLatest==='function'){
     if(result.status==='local-verified')integrity={scope,slot:status.slot,status:'matched'};
     if(integrity?.scope!==scope||integrity?.slot!==status.slot){
      let checked;try{checked=await c.verifyLatest({automatic:true,expectedSlot:status.slot})}catch{checked={status:'unavailable',slot:status.slot}}
      if(!live())return result;
      // Check that the journal still describes the same active generation.
      const current=await c.status();if(!live())return result;
      if(!current.enabled||current.mode!=='folder'||!todayVerified(current)||current.slot!==status.slot||current.jobStatus!=='local-verified'){integrity=null;report(null);return result}
      integrity={scope,slot:status.slot,status:checked?.slot===status.slot?checked.status:'unavailable'};
     }
     report(integrityMessage(integrity?.status));return result;
    }
    report(null);return result;
   }
   if(status.mode==='download'){
    let message=backupHealthMessage(status,null);
    if(!message&&status.jobStatus==='not-attempted')message=win.navigator.onLine===false?'オフラインのため本日の自動ダウンロードを待機しています。':'本日のダウンロード要求を確認できません。';
    report(message);return result;
   }
   // Query permission only, never prompt or scan files. This is after the save path.
   let access=null;try{access=await c.folderAccess()}catch{access={permission:'unknown'}}
   if(!live())return result;
   let message=backupHealthMessage(status,access);
   if(!message&&access?.permission!=='granted')message='端末のバックアップフォルダ権限を確認できません。';
   if(!message&&['state-unavailable','unavailable','setup-required'].includes(result.status)&&status.jobStatus==='not-attempted')message='本日の端末保存を確認できません。保存状況を確認してください。';
   if(!message&&win.navigator.onLine===false&&status.jobStatus==='not-attempted')message='オフラインのため本日の自動保存を待機しています。';
   report(message);return result;
  }catch{report('端末のバックアップ設定・保存状態を点検できません。');return result.status==='not-ready'?{status:'unavailable'}:result}}).finally(()=>{busy=null});
  return busy;
 };
 // A user's permission grant may arrive while the scheduled tick is still checking
 // the previous permission. Wait for that exact run, then check the current session.
 // runIfDue's daily journal still prevents duplicate or ambiguous-write retries.
 const refreshAfterPermission=async()=>{
  const scope=getScope(),revision=epoch,pending=busy;
  if(!scope||!available())return {status:'not-ready'};
  if(pending)await pending;
  if(revision!==epoch||getScope()!==scope||!isActive())return {status:'not-ready'};
  // Explicit permission grant permits one new inspection without a timer retry.
  if(integrity?.scope===scope&&integrity.status==='permission-required')integrity=null;
  return tick();
 };
 const recordManualCheck=async(scope,checked)=>{
  const revision=epoch,pending=busy;
  if(pending)await pending;
  if(revision!==epoch||!scope||getScope()!==scope||!isActive()||!checked?.slot)return;
  if(integrity?.scope===scope&&integrity.slot===checked.slot){integrity={scope,slot:checked.slot,status:checked.status};await tick();}
 };
 // The interval is the existing once-per-minute scheduler. UI subscribers do not initiate writes.
 return {getScope,available,supported,controller,tick,refreshAfterPermission,recordManualCheck,getHealth,subscribeHealth,start(){
  if(started)return;started=true;
  doc.addEventListener('visibilitychange',tick);win.addEventListener('online',tick);win.addEventListener('offline',tick);
  timer=win.setInterval(tick,60_000);void tick();
 },stop(){if(!started)return;started=false;epoch++;integrity=null;doc.removeEventListener('visibilitychange',tick);win.removeEventListener('online',tick);win.removeEventListener('offline',tick);win.clearInterval(timer);publish(null,null)}};
}

const statusNames={'not-attempted':'本日未保存','claimed':'実行中または中断・要確認','local-verified':'本日の端末保存・復号照合済み','download-requested':'本日のダウンロード要求済み（保存未確認）','download-verified':'本日の選択ファイル・復号照合済み','review':'要確認'};
const historyNames={'not-attempted':'保存記録なし','claimed':'実行中または中断','local-verified':'端末保存・照合済みの記録','download-requested':'ダウンロード要求のみ（未照合）','download-verified':'選択ファイル・照合済みの記録','review':'要確認'};
const phaseNames={capture:'データ取得・確認',encrypt:'暗号化・復号照合',record:'保存前の記録',write:'保存要求',verify:'保存後の照合',finish:'処理結果の記録'};
const reasonNames={'snapshot-read':'データ取得に失敗','source-auth':'ログイン認証の取得に失敗','source-app-check':'アプリ認証（App Check）の取得に失敗','source-http':'バックアップ元の通信に失敗','source-etag':'バックアップ元の更新識別子を取得できない','invalid-snapshot':'取得データの形式に問題','stale-snapshot':'取得データの日時が古い','encryption-failed':'暗号化処理に失敗','encryption-mismatch':'暗号化ファイルの復号照合に失敗','free-sync-size-limit':'ファイル容量が上限を超過','session-or-pause':'認証・画面表示・停止状態が変化','day-changed':'日本時間の日付が変化','journal-record':'保存前の端末記録に失敗','download-dispatch':'ダウンロード要求の成否が不明','journal-finish':'保存要求後の記録に失敗'};
export const backupFailureText=f=>[Object.hasOwn(phaseNames,f?.phase)?phaseNames[f.phase]:null,Object.hasOwn(reasonNames,f?.reason)?reasonNames[f.reason]:null,[1,2].includes(f?.attempt)?'試行 '+f.attempt+' / 2':null].filter(Boolean).join('・')||'原因の記録なし';
const integrityMessage=status=>status==='missing'?'本日の照合済み暗号化ファイルが端末に見つかりません。OneSync・保存先を確認してください。自動再作成はしません。':status==='mismatch'?'本日の端末ファイルが保存時の記録と一致しません。上書きせず保存先を確認してください。':null;
const todayVerified=status=>['local-verified','download-verified'].includes(status?.jobStatus)&&typeof status.slot==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(status.slot)&&status.lastVerifiedSlot===status.slot;
export function backupHealthMessage(status,access){
 if(!status?.configured||!status.enabled)return null;
 if(status.jobStatus==='review'){
  const detail=backupFailureText(status.failure);
  if(status.mode==='download'&&['waiting','due'].includes(status.retryState))return '本日の保存処理は要確認です。'+detail+'。保存要求前の失敗のため、10分経過後、アプリ表示・オンライン時に1回だけ自動再試行します。';
  return '本日の保存処理は要確認です。'+detail+'。自動再試行しません。OneSyncと保存先を確認してください。';
 }
 if(status.jobStatus==='claimed')return '保存処理が実行中、または中断されています。状態を確認してください。';
 if(todayVerified(status))return null;
 const last=status.lastVerifiedSlot;
 const days=last?(Date.parse(status.slot)-Date.parse(last))/86400000:null;
 if(last&&!Number.isFinite(days))return '保存記録の日付を確認できません。';
 if(days!==null&&days<0)return '端末の日付設定を確認してください。保存記録の日付が未来です。';
 if(status.mode==='download'){
  if(!last||days>=7)return 'バックアップの保存・転送を確認し、OneDrive設定でファイルを照合してください。';
  if(status.jobStatus==='download-requested')return null;
  return null;
 }
 if(access?.permission==='unknown')return 'フォルダの権限状態を確認できません。';
 if(access?.permission==='prompt')return '本日の自動保存はフォルダのアクセス許可待ちです。';
 if(access&&access.permission!=='granted')return 'フォルダ権限がないため、自動保存を実行できません。';
 if(!last)return '端末保存・照合済みの記録がまだありません。';
 if(days>=2)return '前回の端末保存から、日付上 '+days+' 日経過しています。保存状況を確認してください。';
 return null;
}
const errorText=err=>{
 const code=String(err?.message||'');
 if(err?.name==='AbortError')return '操作をキャンセルしました。';
 if(code.includes('WRONG_BACKUP_FOLDER'))return '指定された専用フォルダを選択してください。';
 if(code.includes('RECOVERY_CONFIRMATION'))return '復旧コードが一致していません。';
 if(code.includes('DECRYPTION_FAILED'))return '復旧コードが違うか、ファイルが破損しています。';
 if(code.includes('BACKUP_SCOPE'))return 'この環境・アカウント用のバックアップではありません。';
 if(code.includes('FOLDER_PERMISSION'))return 'フォルダへのアクセスを許可してください。';
 if(code.includes('SETUP_EXISTS'))return '既に設定されています。復旧キーは上書きしません。';
 if(code.includes('BACKUP_PAUSE_REQUIRED'))return '先に自動保存を停止してください。';
 if(code.includes('BACKUP_HASH_MISMATCH')||code.includes('INVALID_BACKUP_FILE'))return '対象の暗号化ファイルと一致しません。ファイル名・内容を確認してください。';
 if(code.includes('HISTORY_UNAVAILABLE'))return '保存履歴を読み込めません。アプリを更新してもう一度確認してください。';
 return '操作を完了できませんでした。認証・画面表示・フォルダの権限を確認してください。';
};

export function createOneSyncPanel(React,runtime){
 const e=React.createElement;
 return function OneSyncPanel({onRestore,onClose}){
  const [status,setStatus]=React.useState(null),[access,setAccess]=React.useState(null),[enroll,setEnroll]=React.useState(null),
   [code,setCode]=React.useState(''),[opt,setOpt]=React.useState(false),[folder,setFolder]=React.useState(null),
   [file,setFile]=React.useState(null),[restoreCode,setRestoreCode]=React.useState(''),[busy,setBusy]=React.useState(false),[message,setMessage]=React.useState(''),[history,setHistory]=React.useState(null),[fileCheck,setFileCheck]=React.useState(null),[modeOpt,setModeOpt]=React.useState(false),[checkFile,setCheckFile]=React.useState(null);
  const life=React.useRef({active:true,task:false,enroll:null,scope:runtime.getScope()});
  const valid=()=>life.current.active&&runtime.getScope()===life.current.scope;
  const resetEnrollment=()=>{life.current.enroll?.cancel();life.current.enroll=null;setEnroll(null);setCode('');setOpt(false);setFolder(null)};
  const refresh=async()=>{const c=runtime.controller(),s=await c.status();let a=null;try{if(s.configured&&s.mode!=='download')a=await c.folderAccess()}catch{a={permission:'unknown'}}if(valid()){setStatus(s);setAccess(a)}return {status:s,access:a}};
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
  const isDownload=status?.mode==='download',pattern=runtime.getScope()?.startsWith('production:')?'tk-kakeibo-download-prod-????????-????-????-????-????????????.tkb':'tk-kakeibo-download-stage-????????-????-????-????-????????????.tkb';
  const health=backupHealthMessage(status,access);
  // The detailed report is an explicit read-only snapshot, not a background folder scan.
  const currentHistory=history?.today===status?.slot&&history?.recent?.[0]?.status===status?.jobStatus?history:null;
  return e('div',{style:{overflowY:'auto',minHeight:0,display:'grid',gap:12,paddingBottom:8,fontSize:13,lineHeight:1.6},'aria-label':'OneDriveバックアップ'},
   e('strong',{style:{fontSize:16}},'OneDrive 暗号化バックアップ'),
   e('div',null,'追加課金なし。アプリを開いている間（オンライン時）に、1日1回、暗号化バックアップを実行します。アプリを閉じている間は実行されません。'),
   !supported&&e('div',{role:'status'},'このブラウザではフォルダへの直接保存に対応していません。対応するChrome等で設定してください。'),
   supported&&e('section',{style:section},
    e('strong',null,'自動バックアップ設定'),
    status?e('div',null,status.configured?(status.enabled?'有効':'停止中'):'未設定'):e('div',null,'設定を確認中…'),
    status?.configured&&e('div',null,'保存方式：',isDownload?'自動ダウンロード（フォルダ許可不要）':'専用フォルダへの直接保存',e('br'),isDownload?'保存先：Chromeのダウンロード先':'専用フォルダ：内部ストレージ / '+FOLDER_NAME,e('br'),'OneSync：アップロードのみ（OneDriveへの転送はOneSyncで確認）'),
    status?.configured&&!status.enabled&&e('details',null,e('summary',null,'保存方式を変更'),
     e('p',null,isDownload?'直接保存へ戻す場合、OneSyncの端末フォルダを「'+FOLDER_NAME+'」に戻してください。':'ダウンロード方式では端末への保存完了をアプリから直接確認できません。従来の復旧コードは変更されません。'),
     e('p',null,isDownload?'直接保存の対象パターン：tk-kakeibo-????????-????-????-????-????????????.tkb':'OneSyncの端末フォルダ：Download、アップロードのみ、サブフォルダ除外・名前でファイルを選択を有効にし、対象パターンを次の1行に限定してください。'),
     !isDownload&&e('code',{style:{overflowWrap:'anywhere',userSelect:'all'}},pattern),
     e('label',null,e('input',{type:'checkbox',checked:modeOpt,onChange:x=>setModeOpt(x.target.checked)}),'OneSyncの設定と同期対象を確認しました'),
     btn(isDownload?'直接保存に切り替える':'自動ダウンロードに切り替える',act(async()=>{await runtime.controller().setMode(isDownload?'folder':'download',{explicitOptIn:modeOpt});setModeOpt(false);setHistory(null);setFileCheck(null);await refresh();setMessage('保存方式を変更しました。同期設定を確認してから自動保存を再開してください。')}),!modeOpt)
    ),
    status?.configured&&e('div',null,'最終'+(isDownload||status.lastVerifiedMethod==='download'?'ファイル照合日：':'端末保存日：'),status.lastVerifiedSlot||'未確認',e('br'),statusNames[status.jobStatus]||'未確認',e('br'),'OneDrive到達：未確認'),
    health&&e('div',{role:'status','aria-live':'polite',style:{border:'1px solid #b77938',borderRadius:8,padding:9}},'⚠ ',health),
    status?.configured&&!isDownload&&access?.permission!=='granted'&&e('div',null,
     e('div',null,todayVerified(status)?'本日の端末保存は完了しています。最新ファイルの再照合や翌日以降の保存には再許可が必要になる場合があります。':access?.permission==='unknown'?'フォルダ権限を確認できません。':'フォルダ権限が必要です。'),
     e('small',null,'ブラウザによっては再読み込み・再起動後にフォルダ権限の許可が必要になります。「毎回許可」等の選択肢がある場合は利用できます。'),
     btn('アクセスを許可',act(async()=>{
      const permission=await access.request();if(!valid())return;
      if(permission==='granted'&&status.enabled)await runtime.refreshAfterPermission();
      if(!valid())return;
      const current=await refresh();if(!valid())return;
      if(todayVerified(current.status))setMessage('本日の端末保存・復号照合済みです。OneDrive到達は未確認です。');
      else if(current.access?.permission==='granted')setMessage('フォルダへのアクセスを許可しました。保存状況を確認してください。');
      else setMessage('フォルダのアクセス権限が必要です。ブラウザの許可状態を確認してください。');
     }),typeof access?.request!=='function')),
    status?.configured&&btn(status.enabled?'自動保存を停止':'自動保存を再開',act(async()=>{await runtime.controller().setEnabled(!status.enabled);await refresh();void runtime.tick()})),
    status?.configured&&status.enabled&&btn('本日の保存を確認・実行',act(async()=>{const r=await runtime.tick();if(valid())setMessage(r.reason==='free-sync-size-limit'?'暗号化ファイルが10 MBを超えたため保存を中止しました。':r.status==='local-verified'?'端末保存・復号照合済み。OneDrive到達は未確認です。':r.status==='skipped'?'本日の状態を確認しました。':r.status==='setup-required'?'フォルダのアクセス権限を確認してください。':r.status==='download-requested'?'ダウンロード要求済み。保存完了・OneDrive到達は未確認です。':'処理結果を確認してください。');await refresh()})),
    isDownload&&status?.configured&&e('small',null,'端末保存の完了とOneDrive到達は自動確認できません。OneSyncの履歴・OneDriveのファイルをご確認ください。保存要求前の一部の失敗に限り、10分後に1回だけ再試行します。保存要求後・中断・旧版の失敗記録は再試行しません。'),
    status?.latestDownload&&e('div',{style:section},e('strong',null,'最新のダウンロードファイルを照合'),
     e('div',{style:{overflowWrap:'anywhere'}},status.latestDownload.slot,'：',status.latestDownload.name),
     e('div',null,status.latestDownload.status==='download-verified'?'選択ファイル・復号照合済み':'未照合'),
     e('input',{type:'file',accept:'.tkb',style:field,onChange:x=>setCheckFile(x.target.files?.[0]||null)}),
     btn('選択したファイルを照合',act(async()=>{await runtime.controller().verifyDownloaded({file:checkFile});if(valid()){setCheckFile(null);setMessage('選択ファイルのSHA-256・復号照合済み。OneDrive到達は未確認です。');await refresh()}}),!checkFile),
     e('small',null,'選択したファイルと生成時の記録を照合します。取得元・OneDriveへの到達を証明するものではありません。')
    ),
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
   supported&&status?.configured&&e('section',{style:section},
    e('strong',null,'保管世代・保存履歴'),
    e('div',null,'日次30日・週次12週（月曜始まり）・月次24ヶ月を保管目安とします。週・月は各期間の最新照合済み記録を選びます。'),
    btn('この端末の保存履歴を点検',act(async()=>{
     setHistory(null);const c=runtime.controller();
     if(typeof c.history!=='function')throw Error('HISTORY_UNAVAILABLE');
     const report=await c.history();await refresh();if(valid())setHistory(report);
    })),
    currentHistory&&e('div',null,
     e('small',null,'点検対象日：',currentHistory.today,'（日本時間）'),
     e('div',null,'日次：',currentHistory.daily.length,' / 30 日'),
     e('div',null,'週次：',currentHistory.weekly.length,' / 12 週'),
     e('div',null,'月次：',currentHistory.monthly.length,' / 24 ヶ月'),
     e('div',null,'重複を除く保管目安：',currentHistory.distinctCount,' 世代（照合済み記録 ',currentHistory.recordCount,' 件／過去24ヶ月）'),
     e('details',null,e('summary',null,'保管目安の日付'),e('div',null,'日次：',currentHistory.daily.join('、')||'なし'),e('div',null,'週次：',currentHistory.weekly.join('、')||'なし'),e('div',null,'月次：',currentHistory.monthly.join('、')||'なし')),
     e('details',null,e('summary',null,'直近7日間の記録'),...currentHistory.recent.map(r=>e('div',{key:r.slot},r.slot,'：',historyNames[r.status]||'要確認',r.status==='review'?'（'+backupFailureText(r)+'）':'')))
    ),
    e('small',null,'この端末・ブラウザ・アカウントの照合済み記録だけを集計します。ダウンロード要求のみは保管世代に数えません。ファイルの現存やOneDrive到達は未照合です。記録がない日には未設定・未起動の日も含まれます。ファイルの削除は行いません。'),
    !isDownload&&status.lastVerifiedMethod!=='download'&&status.lastVerifiedSlot&&btn('最新の端末保存ファイルを照合',act(async()=>{
     setFileCheck(null);const c=runtime.controller();if(typeof c.verifyLatest!=='function')throw Error('HISTORY_UNAVAILABLE');
     const report=await c.verifyLatest();await refresh();if(valid()){setFileCheck(report);if(typeof runtime.recordManualCheck==='function')await runtime.recordManualCheck(life.current.scope,report);}
    }),access?.permission!=='granted'),
    fileCheck?.slot===status.lastVerifiedSlot&&fileCheck&&e('div',{role:'status','aria-live':'polite'},
     fileCheck.slot,'：',({'matched':'端末ファイルは保存時と一致しています。','missing':'端末に該当ファイルが見つかりません。','mismatch':'端末ファイルが保存時の記録と一致しません。','permission-required':'フォルダ権限を確認してください。','unavailable':'端末ファイルを確認できません。'})[fileCheck.status]||'照合できません。',' OneDrive到達は未確認です。'),
    !isDownload&&e('small',null,'自動保存が有効な場合は、当日分の照合済みファイルをアプリ起動後に1回、既存権限で再点検します。権限要求や再作成は行いません。手動の照合も最新1件だけを対象とし、復元・削除・クラウド照会はしません。')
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
