// Cache only this application’s static shell. Never cache household data or arbitrary URLs.
const CACHE_VERSION = "v2026.12.20.RECEIPT-NORMALIZE-RC2";
const CACHE_NAME = `tokuhara-kakeibo-${CACHE_VERSION}`;
const CACHE_PREFIX = CACHE_NAME.slice(0,-CACHE_VERSION.length);
const APP_SHELL = ["./", "./index.html", "./finance-core.mjs", "./nextphase.html", "./asset-phase2b.mjs", "./month-integrity.mjs", "./receipt-integrity.mjs", "./split-integrity.mjs", "./ai-integrity.mjs", "./export-calendar.mjs", "./backup-integrity.mjs", "./personal-recurring.mjs", "./auth-session.mjs", "./local-cache.mjs", "./cloud-read.mjs", "./cloud-save.mjs", "./month-cas.mjs", "./backup-transport.mjs", "./onesync-crypto.mjs", "./onesync-store.mjs", "./onesync-controller.mjs", "./onesync-panel.mjs"];
const SCOPE = new URL(self.registration.scope);
const SHELL_URLS = new Set(APP_SHELL.map(path=>new URL(path,SCOPE).href));
const INDEX_URL = new URL("./index.html",SCOPE).href;
const ROOT_URL = SCOPE.href;

self.addEventListener("install",event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_NAME);
    await cache.addAll([...SHELL_URLS].map(url=>new Request(url,{cache:"reload",credentials:"same-origin"})));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    // Leave other applications and the other environment untouched.
    await Promise.all(keys.filter(key=>key!==CACHE_NAME&&key.startsWith(CACHE_PREFIX)&&/^v[0-9][0-9A-Za-z.-]*$/.test(key.slice(CACHE_PREFIX.length))).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET"||request.headers.has("Authorization")||request.headers.has("Range"))return;
  const url=new URL(request.url);
  if(url.origin!==SCOPE.origin)return;
  // Only exact static shell URLs; query strings and unrelated same-origin paths are not cached.
  if(!SHELL_URLS.has(url.href))return;
  const fallback=url.href===ROOT_URL?INDEX_URL:url.href;
  event.respondWith((async()=>{
    try{return await fetch(request);}
    catch(error){
      const cache=await caches.open(CACHE_NAME);
      const stored=await cache.match(fallback);
      if(stored)return stored;
      throw error;
    }
  })());
});
