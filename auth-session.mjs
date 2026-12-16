// One isolated state machine per document. Dependencies supplied by the caller.
export function createAuthSession({tkCurrentUid,tkCloudBaselines,clearSensitiveLocalCache}){
let tkObservedUid=undefined,tkSessionFrozen=false;
function tkObserveAuthSession(user){
 const uid=user?user.uid:null;
 if(tkSessionFrozen)return false;
 if(tkObservedUid===undefined){tkObservedUid=uid;return true;}
 if(tkObservedUid===uid)return true;
 tkSessionFrozen=true;
 tkCloudBaselines.clear();
 clearSensitiveLocalCache();
 return false;
}
function tkRequireReadSession(expected){
 const uid=tkCurrentUid();
 if(!uid||tkSessionFrozen||uid!==tkObservedUid||(expected!==undefined&&uid!==expected))throw Error("認証状態が変更されました。再読み込みしてください");
 return uid;
}

 return {tkObserveAuthSession,tkRequireReadSession};
}
