// Local household cache helpers. Storage getters remain lazy so access errors keep their original handling.
// Session guards and verified cloud reads/writes remain the responsibility of the caller.
export function cacheKeyForAuth(getAuth,t){const e=getAuth(),n=e&&e.auth&&e.auth.currentUser;return n?"fb2_"+n.uid+"_"+t:null}
export function clearSensitiveCache(getLocal,getSession){
 try{for(let t=getLocal().length-1;t>=0;t--){const e=getLocal().key(t);e&&(e.startsWith("fb_")||e.startsWith("fb2_"))&&getLocal().removeItem(e)}getLocal().removeItem("tokuhara_pre_restore_backup")}catch{}
 try{getSession().removeItem("tokuhara_pre_restore_backup")}catch{}
}
export function writeVerifiedCache(getLocal,localKey,key,value){
 try{if(localKey){getLocal().setItem(localKey,value);getLocal().removeItem("fb_"+key)}}catch{}
}
export function readCachedValue(getLocal,localKey){return localKey?getLocal().getItem(localKey):null}
export function writeMonthCache(getLocal,cacheKey,encoded){try{if(cacheKey)getLocal().setItem(cacheKey,encoded)}catch{}}
export function clearRestoredCache(getLocal){
 try{for(let i=getLocal().length-1;i>=0;i--){const key=getLocal().key(i);if(key&&(key.startsWith("fb_")||key.startsWith("fb2_")))getLocal().removeItem(key)}}catch{}
}
