// Common styles and wording for the three PDF-assisted forms.
export const pdfPrivacy='PDFは端末内で読み取ります。原本は送信・保存しません。';
export function payrollFormStyles(h,accent){
 const button={minHeight:44,padding:'10px 12px',borderRadius:10,border:'1px solid '+h.glassBorder,background:h.inputBg,color:h.t1,fontSize:14,fontWeight:700,cursor:'pointer'};
 const control={width:'100%',boxSizing:'border-box',minHeight:44,padding:10,border:'1px solid '+h.glassBorder,borderRadius:10,color:h.t1,background:h.inputBg,fontSize:16};
 return {button,primary:{...button,background:accent||'#6330bf',color:'white',border:0},control,section:{border:'1px solid '+h.glassBorder,borderRadius:12,padding:12,display:'grid',gap:9,minWidth:0}};
}
// Guard the explicit app navigation paths; never intercept unrelated page events.
let activeGuard=null;
export function registerPayrollDraftGuard(guard){activeGuard=guard;return()=>{if(activeGuard===guard)activeGuard=null;};}
export function mayLeavePayrollDraft(){return !activeGuard||activeGuard();}

// Fixed messages only; never display exception text, PDF contents or file names.
export function pdfReadMessage(reason,diagnostic){
 const reasons={
  'password-required':'PDFを開くためのパスワードが必要です。',
  'restricted':'暗号化・アクセス制限があるPDFです。',
  'no-text':'読み取れる文字がありません。',
  'one-page-only':'複数ページのPDFには未対応です。',
  'layout-or-limit':'文字配置が複雑、または読み取り上限を超えています。',
  'kind-unknown-or-mismatch':'明細の種類を確認できませんでした。',
  'kind-title-not-found':'表題・金額の項目名を確認できませんでした。',
  'kind-title-with-labels':'金額の項目名は検出しましたが、表題または金額・支給月の対応を確定できませんでした。',
  'no-amount':'金額の候補を特定できませんでした。',
  'sandbox-unavailable':'安全な読み取り機能を起動できませんでした。画面を再読み込みしてお試しください。',
  'timeout':'読み取りが制限時間内に完了しませんでした。',
  'file-size-or-type':'PDF形式または10MB以下のファイルかご確認ください。',
  'pdf-unreadable':'PDFの文字読み取りに失敗しました。'
 };
 const summary=(Object.hasOwn(reasons,reason)?reasons[reason]:reasons['pdf-unreadable'])+' 手入力できます。';
 if(!diagnostic)return summary;
 const labels={gross:'額面',net:'手取り',deductionTotal:'控除合計',payMonth:'支給月',payment:'支払金額',withholdingTax:'源泉徴収税額',employmentIncome:'給与所得控除後',year:'年分'};
 const states={candidate:'候補あり',blank:'金額等なし',unread:'未特定',ambiguous:'複数候補'};
 return summary+' 読取診断（値は非表示）：'+Object.entries(labels).filter(([k])=>Object.hasOwn(diagnostic,k)&&Object.hasOwn(states,diagnostic[k])).map(([k,label])=>label+'='+states[diagnostic[k]]).join('／')+'。';
}
