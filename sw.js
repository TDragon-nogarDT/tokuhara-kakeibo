// Cache only this application’s static shell. Never cache household data or arbitrary URLs.
const CACHE_VERSION = "v2026.12.21.ONESYNC-PERMISSION-RC1";
const CACHE_NAME = `tokuhara-kakeibo-${CACHE_VERSION}`;
const CACHE_PREFIX = CACHE_NAME.slice(0,-CACHE_VERSION.length);
const APP_SHELL = ["./", "./index.html", "./finance-core.mjs", "./nextphase.html", "./asset-phase2b.mjs", "./month-integrity.mjs", "./receipt-integrity.mjs", "./split-integrity.mjs", "./ai-integrity.mjs", "./export-calendar.mjs", "./backup-integrity.mjs", "./personal-recurring.mjs", "./auth-session.mjs", "./local-cache.mjs", "./cloud-read.mjs", "./cloud-save.mjs", "./month-cas.mjs", "./backup-transport.mjs", "./onesync-crypto.mjs", "./onesync-store.mjs", "./onesync-controller.mjs", "./onesync-panel.mjs"];
const SHELL_INTEGRITY = {"./":"sha256-Ese45tanJtNghnl6RovKyPl43uO6cw0iv14esxXG8m8=","./index.html":"sha256-Ese45tanJtNghnl6RovKyPl43uO6cw0iv14esxXG8m8=","./finance-core.mjs":"sha256-tX2NSgUaA5D1r6FkG9Ouu49cKy3aysxTJMnhqDVAR7M=","./asset-phase2b.mjs":"sha256-LiOW+V1v9VbjWDjAAov8sW9aHWO2j/fJDCaK+og5lt8=","./month-integrity.mjs":"sha256-zJWki8jvpe0PHNPDkO2PFs+t4ji2HdTMn8dIN5Sz0f0=","./receipt-integrity.mjs":"sha256-1BxjJk/ZF1oU7ZzCpqhhqsOyGvH/7R1rjs8WAMWqLiI=","./split-integrity.mjs":"sha256-Pc1geW4dk3/rQNPlD1GLWRQc8PFcPGrx4VCqpSfsAj4=","./ai-integrity.mjs":"sha256-0EJYQh8jj4n/0VVmi09duKGzo+8RI68f/mWw8Yfxm9c=","./export-calendar.mjs":"sha256-A9WfyrcPHEpPzDu7E5MrtQm+xEkWJAfwk5h9Hwrhn04=","./backup-integrity.mjs":"sha256-exxW5CU4nTYI/UV6uUHZVLd6lVABJj08RAWbaTmb02s=","./personal-recurring.mjs":"sha256-RrddHj210ZDm/H4Kvo4F8c7bcpTQGOU6xGaU0XTv4ps=","./auth-session.mjs":"sha256-4CZfBFumm2yrq9y83Mm2Bfe0PtfUM/xGYhJRYz8FRXo=","./local-cache.mjs":"sha256-S9m3X4SDL/AzfGzwoTe1t6xJho/dQngLdZ7VZbm9YbY=","./cloud-read.mjs":"sha256-4U6whQd18tYwigsRblybcTuQEahfZH8LYv+X+dA0P3I=","./cloud-save.mjs":"sha256-/Z1qwApdEgdCXE3Mn7y+ZiW3QX6BvQev0O1bWHjJ6Hg=","./month-cas.mjs":"sha256-AWc8XSYh6oGOZrXhv7QV9SI+b0hKzfXgEaVywUxamQE=","./backup-transport.mjs":"sha256-Ct74h8SejREOvc8vilCYrWu6n9Ux0SHEXNMC32k0Zl0=","./onesync-crypto.mjs":"sha256-M74zitFjGjFHlQ3ww6SS8yVW9dwgHN4NeHKjCfcPO1o=","./onesync-store.mjs":"sha256-aOxBp7dFjyMot6c7qk3Cda89t5XUfRMr3+u5iPS3Tks=","./onesync-controller.mjs":"sha256-VrTJqCCBW8HT0ZH+3IKLE61y8eOdq6BMy01EwoeCYfg=","./onesync-panel.mjs":"sha256-UQTsVQNJ13axFAllcUVw5qhwKXeWRmTxBWEAjT12EYw=","./nextphase.html":"sha256-09EIUA/vP5+/uyb5AXtya6qbwzmvhhCMyx+zBJIL3xo="};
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

self.addEventListener("install",event=>{
  event.waitUntil((async()=>{
    const existed=(await caches.keys()).includes(CACHE_NAME);
    const cache=await caches.open(CACHE_NAME);
    try{
      // Cache.addAll is all-or-nothing; SRI rejects any unexpected response body.
      await cache.addAll([...SHELL_URLS].map(([url,path])=>verifiedRequest(url,path)));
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
      if(stored)return stored;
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
