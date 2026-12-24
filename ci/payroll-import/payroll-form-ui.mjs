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
