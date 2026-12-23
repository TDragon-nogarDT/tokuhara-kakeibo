// Run the same reviewed regression suite against source or an isolated public directory.
// No credentials, network or deployment commands.
import assert from 'node:assert/strict';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const [mode,dir]=process.argv.slice(2);
assert(['source','staging'].includes(mode)&&dir,'Usage: check-release-suite.mjs source|staging ROOT');
const root=path.resolve(dir),repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const html=path.join(root,'index.html'),sw=path.join(root,'sw.js');
const run=(script,args=[],flags=[],env={})=>{
 console.log('CHECK '+script+(env.TZ?' TZ='+env.TZ:''));
 execFileSync(process.execPath,[...flags,path.join(repo,script),...args],{cwd:repo,stdio:'inherit',env:{...process.env,...env}});
};
run('security/check-line-endings.mjs',[html,sw,path.join(root,'finance-core.mjs')]);
run('security/check-supply-chain.mjs',[html]);
run('ci/check-app.mjs',[root]);
run('ci/payroll-import/check-core.mjs');
run('ci/payroll-import/check-isolated-client.mjs');
run('ci/check-module-graph.mjs',[root,...(mode==='staging'?['--exact']:[])],['--experimental-vm-modules']);
for(const name of ['finance','unified-report','asset-analysis','synthetic-acceptance','backup-integrity','personal-recurring','local-cache','cloud-read','cloud-save','month-cas','month-close','month-save-outcome','realtime-sync','source-layout','ai-integrity'])run('ci/check-'+name+'.mjs',[root]);
for(const name of ['income','auth','rest-auth','auth-session','backup','source-boundaries'])run('ci/check-'+name+'.mjs',[html]);
run('ci/audit-joint-expenses.mjs',['--test',root]);
run('ci/audit-financial-integrity.mjs',['--test',root]);
run('ci/check-backup-generation.mjs',[root]);
run('ci/check-browser-local-backup.mjs');
run('ci/check-onesync-app-controller.mjs');
run('ci/check-onesync-download.mjs');
run('ci/check-onesync-runtime.mjs');
run('ci/check-onesync-history.mjs');
run('ci/check-onesync-alert.mjs');
run('ci/check-browser-mobile-backup.mjs');
run('ci/check-browser-mobile-folder-ui-node.mjs');
run('ci/check-sw.mjs',[sw]);
run('ci/check-expense-layout-browser.mjs',[root]);
run('ci/check-integrated-ui-browser.mjs',[root]);
run('ci/check-app-flow-browser.mjs',[root]);
for(const TZ of ['Asia/Tokyo','UTC'])run('ci/check-export-calendar.mjs',[root],[],{TZ});
console.log('PASS: complete reviewed '+mode+' release regression suite');
