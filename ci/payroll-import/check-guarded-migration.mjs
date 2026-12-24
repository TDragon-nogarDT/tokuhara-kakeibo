import assert from 'node:assert/strict';
import {planGuardedRules,planFreshEpoch} from './guarded-migration.mjs';
import {HISTORY_ANCHORS} from './history-anchors.mjs';
const allowed="auth != null && (auth.uid === 'fixture-a' || auth.uid === 'fixture-b')";
const family={data:{'.read':allowed,'.write':allowed},unrelated:{'.read':false}};
const rules={households:{tokuhara_family_v1:family,other:{'.read':false}},publicFixture:{'.read':true}};
const before=structuredClone(rules),result=planGuardedRules(rules),target=result.households.tokuhara_family_v1;
assert.deepEqual(rules,before);
assert.deepEqual(result.publicFixture,rules.publicFixture);assert.deepEqual(result.households.other,rules.households.other);assert.deepEqual(target.unrelated,family.unrelated);
assert.equal(target.data['.read'],allowed);assert(target.data['.write'].startsWith('('+allowed+') && '));
assert.equal(target[HISTORY_ANCHORS]['.read'],allowed);
for(const edit of [
 n=>n['.write']=true,n=>n['.read']=true,n=>n.households['$any']={},n=>n.households['.write']='auth != null',
 n=>n.households.tokuhara_family_v1['.write']='true',n=>n.households.tokuhara_family_v1.data['.write']='auth != null',
 n=>n.households.tokuhara_family_v1.data['.read']="auth != null && auth.uid === 'fixture-a' || true",
 n=>n.households.tokuhara_family_v1.data['$key']={'.write':true},
 n=>n.households.tokuhara_family_v1[HISTORY_ANCHORS]={},
 n=>n.households.tokuhara_family_v1['payroll_archive_v1']={}
]){
 const bad=structuredClone(rules);edit(bad);assert.throws(()=>planGuardedRules(bad),/個別レビュー/);
}
const data={'tokuhara-master-v2':'{}','personal_2026-12_tocchan':'{}'};
assert.deepEqual(planFreshEpoch({data}),{path:'households/tokuhara_family_v1/data/_write_epoch_v1',value:0});
for(const f of [{data:{}},{data:{...data,_write_epoch_v1:0}},{data:{...data,'tokuhara-payroll-annual-ledger-2026-tocchan-r000001-v1':'{}'}},{data:{...data,'tokuhara-payroll-annual-2026-tocchan-v1':'{}'}},{data:{...data,'tokuhara-income-tax-2026-tocchan-v1':'{}'}},{data:{...data,'personal_2026-12_tocchan':'{"payrollDetailsV1":{}}'}},{data,[HISTORY_ANCHORS]:{}},{data,payroll_archive_v1:{}}])assert.throws(()=>planFreshEpoch(f),/初期化条件/);
console.log('PASS: UID-only authorization preserved, unknown/bypass rule shapes rejected, no data changes, fresh initialization only');

// Exact household membership policy, separate from UID-only staging.
const {productionLegacyRuleFixture,planProductionGuardedRules,planProductionFreshEpoch,PRODUCTION_MEMBER_CHECK}=await import('./guarded-migration.mjs');
const prod=productionLegacyRuleFixture(),prodBefore=structuredClone(prod),prodNext=planProductionGuardedRules(prod);
assert.deepEqual(prod,prodBefore);assert.deepEqual(prodNext.householdMembers,prod.householdMembers);
const prodFamily=prodNext.households.tokuhara_family_v1;
assert.equal(prodFamily['.read'],PRODUCTION_MEMBER_CHECK);assert.equal(prodFamily['.write'],false);
assert(prodFamily.data['.write'].startsWith('('+PRODUCTION_MEMBER_CHECK+') && '));
assert.equal(prodFamily[HISTORY_ANCHORS]['.read'],PRODUCTION_MEMBER_CHECK);
assert.equal(prodNext['.read'],false);assert.equal(prodNext['.write'],false);
for(const edit of [
 x=>x['.write']=true,x=>x.households['.write']=true,x=>x.households.tokuhara_family_v1['.write']='auth != null',
 x=>x.households.tokuhara_family_v1['.validate']='true',x=>x.households.tokuhara_family_v1.other={},
 x=>x.householdMembers.tokuhara_family_v1.$uid['.write']=true,x=>x.householdMembers.other={},
 x=>x.households.tokuhara_family_v1.data={'.write':true}
]){const changed=structuredClone(prod);edit(changed);assert.throws(()=>planProductionGuardedRules(changed),/個別レビュー/);}
assert.deepEqual(planProductionFreshEpoch({data:{'tokuhara-master-v2':'{}'}}),{path:'households/tokuhara_family_v1/data/_write_epoch_v1',value:0});
assert.throws(()=>planProductionFreshEpoch({data:{'tokuhara-master-v2':'{}'},other:{}}),/初期化条件/);
console.log('PASS production membership policy: exact match, preserve member lookup, remove inherited write, reject unknown policy and data');
