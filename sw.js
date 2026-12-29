// Cache only this application’s static shell. Never cache household data or arbitrary URLs.
const CACHE_VERSION = "v2026.12.29.BACKUP-RETRY-RC27";
const CACHE_NAME = `tokuhara-kakeibo-${CACHE_VERSION}`;
const CACHE_PREFIX = CACHE_NAME.slice(0,-CACHE_VERSION.length);
const APP_SHELL = ["./", "./index.html", "./finance-core.mjs", "./nextphase.html", "./asset-phase2b.mjs", "./month-integrity.mjs", "./receipt-integrity.mjs", "./split-integrity.mjs", "./ai-integrity.mjs", "./export-calendar.mjs", "./backup-integrity.mjs", "./personal-recurring.mjs", "./auth-session.mjs", "./local-cache.mjs", "./cloud-read.mjs", "./cloud-save.mjs", "./month-cas.mjs", "./backup-transport.mjs", "./onesync-crypto.mjs", "./onesync-store.mjs", "./onesync-controller.mjs", "./onesync-panel.mjs","./payroll-feature.mjs","./payroll-sandbox-3d55864a6abdbd740ea1f16d41dfd37ec4fa2c4091cb7e139d4833b0555aed82.html"];
const SHELL_INTEGRITY = {"./":"sha256-fD8GsjXdvtNlL5b4UOXAOcwBx8CXG5pR63kj3BzCl5Y=","./index.html":"sha256-fD8GsjXdvtNlL5b4UOXAOcwBx8CXG5pR63kj3BzCl5Y=","./finance-core.mjs":"sha256-2IQ/gOsUmRh22WyjX+I9nveSPOsx+3rzbkUCUJv6hss=","./asset-phase2b.mjs":"sha256-LiOW+V1v9VbjWDjAAov8sW9aHWO2j/fJDCaK+og5lt8=","./month-integrity.mjs":"sha256-zJWki8jvpe0PHNPDkO2PFs+t4ji2HdTMn8dIN5Sz0f0=","./receipt-integrity.mjs":"sha256-1BxjJk/ZF1oU7ZzCpqhhqsOyGvH/7R1rjs8WAMWqLiI=","./split-integrity.mjs":"sha256-Pc1geW4dk3/rQNPlD1GLWRQc8PFcPGrx4VCqpSfsAj4=","./ai-integrity.mjs":"sha256-scyFv8V9gIuzxt6QiE/8BrRpBCZCUa10PZKz3/7FKVQ=","./export-calendar.mjs":"sha256-A9WfyrcPHEpPzDu7E5MrtQm+xEkWJAfwk5h9Hwrhn04=","./backup-integrity.mjs":"sha256-ROnQ1QISn7rCVsXl0YpW2yL3fJL2+rfTDW30QqfnEAY=","./personal-recurring.mjs":"sha256-RrddHj210ZDm/H4Kvo4F8c7bcpTQGOU6xGaU0XTv4ps=","./auth-session.mjs":"sha256-4CZfBFumm2yrq9y83Mm2Bfe0PtfUM/xGYhJRYz8FRXo=","./local-cache.mjs":"sha256-S9m3X4SDL/AzfGzwoTe1t6xJho/dQngLdZ7VZbm9YbY=","./cloud-read.mjs":"sha256-lW3lq+be5msyiDRCnvGplCII7AgZiq+WcfUpr5XItXg=","./cloud-save.mjs":"sha256-2uJs+MRZYwsJ6hQuvqma/yTtqtZMc8RFmiH2yaozSVs=","./month-cas.mjs":"sha256-5/qDAxiO/CHiRZMn/V7jj/pWcnOKg0EVlsZ69ka0/yk=","./backup-transport.mjs":"sha256-TelqYVX2Bg8T1b2rhV/XtEXAlGdaToha2Rw2pXd2qVA=","./onesync-crypto.mjs":"sha256-NKQ24r0A372El8wPbD4L01TdkBgjHToXMJJAN3uEy8E=","./onesync-store.mjs":"sha256-4ZF3s4Oo9QBwsnQzQEccsG9B7MkfxVv3fVjZNeyA/Eo=","./onesync-controller.mjs":"sha256-nfcuGIG8MbmWfqzmZFmzzW3Xrhq70obEZa5ztdzrlL0=","./onesync-panel.mjs":"sha256-QEKAHuoK86PA9eNlkJuAvY8o7ydAzCIxSF4B/oZ11oM=","./payroll-feature.mjs":"sha256-PtMKilZwehuzh6IS1Ebbjmk59nUKv2W+m95OTsKFnbU=","./nextphase.html":"sha256-09EIUA/vP5+/uyb5AXtya6qbwzmvhhCMyx+zBJIL3xo=","./payroll-sandbox-3d55864a6abdbd740ea1f16d41dfd37ec4fa2c4091cb7e139d4833b0555aed82.html":"sha256-PVWGSmq9vXQOofFtQd/TfsT6LECRy34TnUgzsFVa7YI="};
const SCOPE = new URL(self.registration.scope);
const modulePath=p=>p.endsWith(".mjs");
const shellUrl=(p,v)=>new URL(modulePath(p)?p+"?v="+v:p,SCOPE).href;
const SHELL_URLS = new Map(APP_SHELL.map(p=>[shellUrl(p,CACHE_VERSION),p]));
const MODULE_PATHS = new Set(APP_SHELL.filter(modulePath).map(p=>new URL(p,SCOPE).pathname));
const STAGING = CACHE_VERSION.endsWith("-STAGING");
const sameEnvironment=v=>/^v[0-9][0-9A-Za-z.-]*$/.test(v)&&v.endsWith("-STAGING")===STAGING;
const owned=key=>key.startsWith(CACHE_PREFIX)&&sameEnvironment(key.slice(CACHE_PREFIX.length));
const verifiedRequest=(url,path)=>new Request(url,{cache:"reload",credentials:"same-origin",integrity:SHELL_INTEGRITY[path]});
const unavailable=()=>new Response("Release file unavailable. Reopen the app online.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"}});

// Only an unchanged content-addressed HTML resource has both a stable URL and
// a cryptographically bound filename. Never reuse the entry HTML or versioned
// module responses from another release (including their response URLs).
const reusableShellFile=/^\.\/[a-z0-9-]+-([a-f0-9]{64})\.html$/;
async function verifiedPreviousResponse(previous,url,path){
  const match=path.match(reusableShellFile);
  if(!previous||!match)return null;
  try{
    const response=await previous.match(url);
    if(!response||response.status!==200||response.type!=="basic"||response.redirected||response.url!==url||
       !/^text\/html(?:;|$)/i.test(response.headers.get("Content-Type")||""))return null;
    // Bound the buffer allocation even if a local cache entry was corrupted.
    const body=await response.clone().blob();
    if(body.size===0||body.size>8_000_000)return null;
    const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",await body.arrayBuffer()));
    const hex=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
    const sri="sha256-"+btoa(String.fromCharCode(...digest));
    return hex===match[1]&&sri===SHELL_INTEGRITY[path]?response:null;
  }catch{return null;}
}
self.addEventListener("install",event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    const existed=keys.includes(CACHE_NAME);
    const cache=await caches.open(CACHE_NAME);
    try{
      // A pre-existing current cache keeps the original atomic addAll path.
      // Only a new, not-yet-active cache may be populated in stages.
      let previous=null;
      if(!existed){
        const key=keys.filter(key=>key!==CACHE_NAME&&owned(key)).at(-1);
        if(key)try{previous=await caches.open(key);}catch{}
      }
      const pending=[];
      for(const [url,path] of SHELL_URLS){
        const reused=await verifiedPreviousResponse(previous,url,path);
        if(reused)await cache.put(url,reused);
        else pending.push(verifiedRequest(url,path));
      }
      // Cache.addAll verifies every remaining network response by SRI.
      // An incomplete new cache is removed below; activation is never partial.
      await cache.addAll(pending);
    }catch(error){
      if(!existed)await caches.delete(CACHE_NAME);
      throw error;
    }
    await self.skipWaiting();
  })());
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    // Retain one preceding generation for open tabs; never delete other environments.
    const previous=(await caches.keys()).filter(key=>key!==CACHE_NAME&&owned(key));
    await Promise.all(previous.slice(0,-1).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("message",event=>{
  if(event.data?.type==="TK_PAYROLL_SHELL"){
    const p="./payroll-sandbox-3d55864a6abdbd740ea1f16d41dfd37ec4fa2c4091cb7e139d4833b0555aed82.html",url=shellUrl(p,CACHE_VERSION);
    const ok=event.data.version===CACHE_VERSION&&event.data.path===new URL(url).pathname&&event.data.integrity===SHELL_INTEGRITY[p];
    event.ports?.[0]?.postMessage({ok,version:CACHE_VERSION});return;
  }
  if(event.data?.type==="TK_SHELL_VERSION")event.source?.postMessage({type:"TK_SHELL_VERSION",version:CACHE_VERSION});
});
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET"||request.headers.has("Authorization")||request.headers.has("Range"))return;
  const url=new URL(request.url);
  if(url.origin!==SCOPE.origin)return;
  const path=SHELL_URLS.get(url.href);
  if(path){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE_NAME);
      const stored=await cache.match(url.href);
      if(stored){
        if(path==="./payroll-sandbox-3d55864a6abdbd740ea1f16d41dfd37ec4fa2c4091cb7e139d4833b0555aed82.html"){
          const digest=await crypto.subtle.digest("SHA-256",await stored.clone().arrayBuffer());
          const actual="sha256-"+btoa(String.fromCharCode(...new Uint8Array(digest)));
          if(actual!==SHELL_INTEGRITY[path])return unavailable();
        }
        return stored;
      }
      // Missing entry can be recovered only from exactly matching bytes, never from a different release.
      try{
        const response=await fetch(verifiedRequest(url.href,path));
        return response.ok?response:unavailable();
      }catch{return unavailable();}
    })());
    return;
  }
  // A previously opened, versioned document may ask for its own earlier module.
  // Never fetch an old version from a server that can answer with current bytes.
  const old=url.searchParams.get("v");
  if(!MODULE_PATHS.has(url.pathname)||!old||!sameEnvironment(old)||old===CACHE_VERSION||url.search!=="?v="+old)return;
  event.respondWith((async()=>{
    const name=CACHE_PREFIX+old;
    if(!(await caches.keys()).includes(name))return unavailable();
    return (await (await caches.open(name)).match(url.href))||unavailable();
  })());
});
