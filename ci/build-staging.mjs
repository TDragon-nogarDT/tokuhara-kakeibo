// Generate a staging-only Hosting tree; never deploy from this script.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const stage='tokuhara-kakeibo-staging';
const db='https://tokuhara-kakeibo-staging-default-rtdb.asia-southeast1.firebasedatabase.app';
import {replaceImportMap,replaceShellIntegrity} from './release-shell.mjs';
import {publicFiles as names} from './public-files.mjs';
const source=path.resolve(process.argv[2]||'.'),dest=path.resolve(process.argv[3]||'staging-build');
assert(!fs.existsSync(dest),'Destination already exists; stop');
assert(process.env.STAGING_CLIENT_CONFIG,'STAGING_CLIENT_CONFIG is required');
const cfg=JSON.parse(process.env.STAGING_CLIENT_CONFIG);
const fields=['apiKey','authDomain','databaseURL','projectId','storageBucket','messagingSenderId','appId','measurementId'];
assert.deepEqual(Object.keys(cfg.firebase).sort(),[...fields].sort(),'Unexpected Firebase config fields');
const f=cfg.firebase;
assert(f.projectId===stage&&f.authDomain===stage+'.firebaseapp.com'&&f.databaseURL===db&&f.storageBucket===stage+'.firebasestorage.app','Staging project mismatch');
assert(f.messagingSenderId==='930014725370'&&/^1:930014725370:web:[0-9a-f]+$/.test(f.appId),'Staging Firebase app mismatch');
assert(/^AIza[0-9A-Za-z_-]{35}$/.test(f.apiKey)&&/^G-[A-Z0-9]+$/.test(f.measurementId)&&/^[0-9A-Za-z_-]{30,100}$/.test(cfg.recaptchaSiteKey),'Invalid client config');
const files=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(source,n),'utf8')]));
for(const [name,s] of Object.entries(files))assert(!s.includes('\r'),'LF required: '+name);
const unique=(s,a,b)=>{assert(a&&s.split(a).length===2,'Missing or ambiguous required anchor; stop');return s.replace(a,()=>b)};
const hash=s=>crypto.createHash('sha256').update(s).digest('base64');
const scripts=s=>[...s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
let html=files['index.html'],sw=files['sw.js'];
const oldVersion=html.match(/window\.APP_VERSION="([^"]+)"/)?.[1];
assert(oldVersion&&/^v[0-9A-Za-z.-]+$/.test(oldVersion)&&!oldVersion.endsWith('-STAGING'),'Invalid source version');
const version=oldVersion+'-STAGING';
// Guarded production builds require an explicit isolated staging write boundary.
const releaseGate='function tkPayrollReleaseAllowed(){return window.APP_VERSION==='+JSON.stringify(oldVersion)+'&&location.origin==="https://tdragon-nogardt.github.io"&&["/tokuhara-kakeibo/","/tokuhara-kakeibo/index.html"].includes(location.pathname)&&Yue.projectId==="tokuhara-kakeibo"&&Yue.databaseURL==="https://tokuhara-kakeibo-default-rtdb.firebaseio.com";}';
const stageGate='function tkPayrollReleaseAllowed(){return window.APP_VERSION==='+JSON.stringify(version)+'&&["https://tokuhara-kakeibo-staging.web.app","https://tokuhara-kakeibo-staging.firebaseapp.com","http://127.0.0.1:8787","http://localhost:8787"].includes(location.origin);}';
const oldScripts=scripts(html);
assert(oldScripts.length===5,'Unexpected inline scripts; review staging isolation');
for(const m of oldScripts)assert(html.includes("'sha256-"+hash(m[2])+"'"),'Original CSP hash mismatch');
if(html.includes('function tkPayrollReleaseAllowed(')){html=unique(html,releaseGate,stageGate);}
const configRe=/\{apiKey:"[^"]+",authDomain:"[^"]+",databaseURL:"[^"]+",projectId:"[^"]+",storageBucket:"[^"]+",messagingSenderId:"[^"]+",appId:"[^"]+",measurementId:"[^"]+"\}/g;
const configs=[...html.matchAll(configRe)];
assert(configs.length===2&&configs[0][0]===configs[1][0]&&configs[0][0].includes('projectId:"tokuhara-kakeibo"'),'Production config anchors changed');
const oldConfig=configs[0][0],oldValues=[...oldConfig.matchAll(/:"([^"]+)"/g)].map(m=>m[1]);
for(const key of ['apiKey','appId','measurementId'])assert(!oldValues.includes(f[key]),'Production Firebase identity not allowed');
const newConfig='{'+fields.map(k=>k+':'+JSON.stringify(f[k])).join(',')+'}';
html=html.replace(configRe,()=>newConfig);
const provider=html.match(/ReCaptchaEnterpriseProvider\("([^"]+)"\)/);
assert(provider&&provider[1]!==cfg.recaptchaSiteKey,'App Check provider missing or production key used');
html=unique(html,provider[0],'ReCaptchaEnterpriseProvider('+JSON.stringify(cfg.recaptchaSiteKey)+')');
html=unique(html,'"tokuhara-appcheck-bridge"','"tokuhara-staging-appcheck-bridge"');
html=unique(html,'https://tokuhara-kakeibo-default-rtdb.firebaseio.com',db);
const ac=html.match(/function ac\(\)\{[^\n]+?(?=\nconst AI_PROXY_URL)/)?.[0];
assert(ac==='function ac(){if(Id)return{db:Id,auth:Qd};try{const t=foe().length?Ib():GI(Yue);return Id=jle(t),Qd=Kue(t),{db:Id,auth:Qd}}catch{return null}}','Firebase initializer changed; manual review required');
const origins=JSON.stringify(['https://'+stage+'.web.app','https://'+stage+'.firebaseapp.com','http://localhost:8787','http://127.0.0.1:8787']);
html=unique(html,ac,'function ac(){if(Id)return{db:Id,auth:Qd};try{const allowedOrigins='+origins+';if(!allowedOrigins.includes(location.origin))throw new Error("検証版は指定のテスト環境以外では起動できません");const t=GI(Yue,"tokuhara-staging-only");if(t.options.projectId!=='+JSON.stringify(stage)+'||t.options.databaseURL!=='+JSON.stringify(db)+')throw new Error("検証Firebase以外への接続を拒否しました");return Id=jle(t),Qd=Kue(t),{db:Id,auth:Qd}}catch{return null}}');
html=unique(html,'window.__tokuharaAppCheckReady = (async () => {\n  try {','window.__tokuharaAppCheckReady = (async () => {\n  try {\n    if (!'+origins+'.includes(location.origin)) throw new Error("Staging origin required");');
html=unique(html,'const AI_PROXY_URL="https://tokuhara-kakeibo-ai-proxy.tokuhara-kakeibo.workers.dev";','const AI_PROXY_URL="https://staging-ai-disabled.invalid/forbidden";');
html=unique(html,'async function getAiHeaders(){','async function getAiHeaders(){throw new Error("検証環境ではAI解析を無効にしています。");');
html=unique(html,'window.APP_VERSION="'+oldVersion+'"','window.APP_VERSION="'+version+'"');
const build=html.match(/window\.APP_BUILD="[^"]*"/)?.[0];
html=unique(html,build,'window.APP_BUILD="検証専用・本番Firebaseへ接続禁止・AI解析無効"');
const title=html.match(/<title>[^<]*<\/title>/)?.[0];
html=unique(html,title,'<title>【検証環境】家計管理 '+version+'</title>');
const manifest=html.match(/<link rel="manifest" href="data:application\/manifest\+json,[^"]*"[^>]*>/)?.[0];
html=unique(html,manifest,'<link rel="manifest" href="data:application/manifest+json,'+encodeURIComponent(JSON.stringify({name:'家計管理 検証環境',short_name:'家計・検証',start_url:'/',scope:'/',display:'standalone',background_color:'#0A1929',theme_color:'#1565C0'}))+'" />');
html=unique(html,'</head>','<style id="staging-ribbon-style">:root{--tk-staging-ribbon-offset:72px}body::after{content:"検証環境 '+version+'｜本番データは使用しない";position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#a43a0b;color:white;text-align:center;font:600 13px/24px Arial,sans-serif;pointer-events:none}</style>\n</head>');
html=replaceImportMap(html,files,version);
const changed=scripts(html);
assert(changed.length===oldScripts.length,'Script count changed');
for(let i=0;i<changed.length;i++){
 assert(changed[i][1]===oldScripts[i][1],'Script attributes changed');
 if(changed[i][2]!==oldScripts[i][2])html=unique(html,"'sha256-"+hash(oldScripts[i][2])+"'","'sha256-"+hash(changed[i][2])+"'");
}
for(const m of scripts(html))assert(html.includes("'sha256-"+hash(m[2])+"'"),'Generated CSP hash mismatch');
sw=unique(sw,'const CACHE_VERSION = "'+oldVersion+'";','const CACHE_VERSION = "'+version+'";');
const cacheToken='$'+'{CACHE_VERSION}';
sw=unique(sw,'tokuhara-kakeibo-'+cacheToken,'tokuhara-kakeibo-staging-'+cacheToken);
files['index.html']=html;files['sw.js']=replaceShellIntegrity(sw,files);
const deny=/tokuhara-kakeibo-default-rtdb|tokuhara-kakeibo\.firebaseapp\.com|tokuhara-kakeibo\.firebasestorage\.app|tokuhara-kakeibo-ai-proxy\.tokuhara-kakeibo\.workers\.dev|projectId\s*:\s*["']tokuhara-kakeibo["']/;
for(const [name,s] of Object.entries(files)){
 assert(!deny.test(s),'Production reference remains: '+name);
 for(const value of [...oldValues.filter(v=>v!=='tokuhara-kakeibo'),provider[1]])assert(!s.includes(value),'Production identifier remains: '+name);
}
assert(html.includes('staging-ai-disabled.invalid')&&html.includes('throw new Error("検証環境ではAI解析を無効にしています。")'),'AI disable guard missing');
const temp=fs.mkdtempSync(path.join(path.dirname(dest),'.staging-build-'));
try{
 fs.mkdirSync(path.join(temp,'public'));
 for(const [name,s] of Object.entries(files))fs.writeFileSync(path.join(temp,'public',name),s);
 const hosting={hosting:{site:stage,public:'public',ignore:['firebase.json','**/.*','**/node_modules/**'],headers:[{source:'/',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'**/*.html',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'/sw.js',headers:[{key:'Cache-Control',value:'no-store'}]},{source:'**/*.mjs',headers:[{key:'Cache-Control',value:'no-store'}]}]}};
 fs.writeFileSync(path.join(temp,'firebase.json'),JSON.stringify(hosting,null,2)+'\n');
 fs.writeFileSync(path.join(temp,'.firebaserc'),JSON.stringify({projects:{default:stage}},null,2)+'\n');
 assert(!fs.existsSync(dest),'Destination appeared during build');
 fs.renameSync(temp,dest);
}finally{if(fs.existsSync(temp))fs.rmSync(temp,{recursive:true,force:true});}
console.log('PASS: staging-only build, '+names.length+' files, production identifiers removed, AI disabled, CSP refreshed, '+version);
console.log('NOT DEPLOYED');
