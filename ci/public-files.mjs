// Reviewed public allowlist; never discover files by directory enumeration for deployment.
export const publicModules=Object.freeze([
 'finance-core.mjs','asset-phase2b.mjs','month-integrity.mjs','receipt-integrity.mjs','split-integrity.mjs',
 'ai-integrity.mjs','export-calendar.mjs','backup-integrity.mjs','personal-recurring.mjs',
 'auth-session.mjs','local-cache.mjs','cloud-read.mjs','cloud-save.mjs','month-cas.mjs','backup-transport.mjs','onesync-crypto.mjs','onesync-store.mjs','onesync-controller.mjs','onesync-panel.mjs','payroll-feature.mjs'
]);
export const publicFiles=Object.freeze(['index.html','sw.js',...publicModules,'nextphase.html',"payroll-sandbox-fa98e915687ece2e301bb3e29fbdc46e61c97e7f341181a913f3fb0e82874475.html"]);
export const shellPaths=Object.freeze(['./',...publicFiles.filter(n=>n!=='sw.js').map(n=>'./'+n)]);
