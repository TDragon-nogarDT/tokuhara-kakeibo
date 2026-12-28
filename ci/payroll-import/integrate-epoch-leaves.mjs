// Generate explicitly guarded leaf transports from reviewed app sources.
// Development only; not activated by default in the release candidate.
import assert from 'node:assert/strict';
const anchor=(source,from,to)=>{
 assert.equal(source.split(from).length,2,'Review epoch transport anchor: '+from.slice(0,80));
 return source.replace(from,()=>to);
};
export function integrateEpochLeaves(read,save,month,{modulePath='./epoch-leaf-transport.mjs'}={}){
 const imports='import {guardedLeafRead,guardedLeafPut} from '+JSON.stringify(modulePath)+';\n';
 const getter='const response=await request(url,{method:"GET",headers,cache:"no-store"});';
 const guarded='const {response,epoch}=await guardedLeafRead(url,{method:"GET",headers,cache:"no-store"},{request,checkSession:()=>tkRequireReadSession(sessionUid)});';
 read=imports+anchor(read,getter,guarded);
 read=anchor(read,'return {raw,etag,url,appCheck,sessionUid};','return {raw,etag,url,appCheck,sessionUid,epoch};');
 save=imports+anchor(save,'response=await request(current.url,{method:"PUT",headers,body:JSON.stringify(value),cache:"no-store"});','response=await guardedLeafPut(current,value,{request,checkSession:()=>tkRequireReadSession(sessionUid)});');
 month=imports+anchor(month,getter,guarded);
 month=anchor(month,'return{month,raw,etag,url,appCheck,sessionUid};','return{month,raw,etag,url,appCheck,sessionUid,epoch};');
 month=anchor(month,'const response=await request(state.url,{method:"PUT",headers,body:JSON.stringify(nextRaw),cache:"no-store"});','const response=await guardedLeafPut(state,nextRaw,{request,checkSession:()=>tkRequireReadSession(state.sessionUid)});');
 // A returned authorization rejection from Firebase is a confirmed rejected
 // PATCH, not a lost acknowledgement; a failed request still stays unknown.
 month=anchor(month,'if(response.status===412)throw monthSaveError','if([401,403,412].includes(response.status))throw monthSaveError');
 return {read,save,month};
}
