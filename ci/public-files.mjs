// Reviewed public allowlist; never discover files by directory enumeration for deployment.
export const publicModules=Object.freeze([
 'finance-core.mjs','asset-phase2b.mjs','month-integrity.mjs','receipt-integrity.mjs','split-integrity.mjs',
 'ai-integrity.mjs','export-calendar.mjs','backup-integrity.mjs','personal-recurring.mjs',
 'auth-session.mjs','local-cache.mjs','cloud-read.mjs','cloud-save.mjs','month-cas.mjs','backup-transport.mjs','onesync-crypto.mjs','onesync-store.mjs','onesync-controller.mjs','onesync-panel.mjs','payroll-feature.mjs'
]);
export const publicFiles=Object.freeze(['index.html','sw.js',...publicModules,'nextphase.html',"payroll-sandbox-3d55864a6abdbd740ea1f16d41dfd37ec4fa2c4091cb7e139d4833b0555aed82.html"]);
export const shellPaths=Object.freeze(['./',...publicFiles.filter(n=>n!=='sw.js').map(n=>'./'+n)]);
