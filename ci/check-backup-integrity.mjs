// Exercise the shipped pure backup helpers with synthetic data only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]||'.';
const {tkRestoreDeepEqual:eq,tkValidateBackupData:validate}=await import(pathToFileURL(path.resolve(root,'backup-integrity.mjs')).href);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html.split('import { tkRestoreDeepEqual, tkValidateBackupData } from "./backup-integrity.mjs";').length,2);
assert(!html.includes('function tkRestoreDeepEqual(')&&!html.includes('function tkValidateBackupData('));
const data=Object.freeze({
 'tokuhara-master-v2':'{"fixedExpenses":[],"subscriptions":[],"savings":[]}',
 'tokuhara-month-2026-12-v2':'{"variableExpenses":[],"fixedOverrides":{}}',
 'tokuhara-month-2030-01-v2':'{"variableExpenses":[]}',
 'personal_2026-12_tocchan':'{"expenses":[]}',
 'personal_2026-12_sae':'{"expenses":[]}',
 'tokuhara-asset-master-v1':'{"accounts":[]}',
 'tokuhara-asset-2026-12-v1':'{"balances":{}}',
 'tokuhara-locked-v1':'["2026-11"]',
 'tokuhara-events-v1':'[]',
 'tokuhara-life-events-v1':'[]',
 'tokuhara-addons-advance-donation-v1':'{"schema":2,"advances":[],"donations":[]}',
 'tokuhara-extension-v1':'{"future":true}'
});
const original=JSON.stringify(data);
assert.doesNotThrow(()=>validate(data));
assert.equal(JSON.stringify(data),original);
for(const key of ['tokuhara-master-v2','tokuhara-month-2026-12-v2']){
 const partial={...data};delete partial[key];
 if(key.startsWith('tokuhara-month-'))delete partial['tokuhara-month-2030-01-v2'];
 assert.throws(()=>validate(partial));
}
for(const input of [null,[],{},'text',1])assert.throws(()=>validate(input));
for(const [key,value] of [
 ['tokuhara-master-v2','{"fixedExpenses":[],"subscriptions":[]}'],
 ['tokuhara-month-2026-00-v2','{"variableExpenses":[]}'],
 ['tokuhara-month-2026-12-v2','{"variableExpenses":{} }'],
 ['tokuhara-month-2026-12-v2','{"variableExpenses":[],"fixedOverrides":null}'],
 ['personal_2026-12_other','{"expenses":[]}'],
 ['personal_2026-12_sae','{"expenses":null}'],
 ['tokuhara-asset-master-v1','{"accounts":{}}'],
 ['tokuhara-asset-2026-13-v1','{"balances":{}}'],
 ['tokuhara-asset-2026-12-v1','{"balances":[]}'],
 ['tokuhara-locked-v1','["2026-00"]'],
 ['tokuhara-life-events-v1','{}'],
 ['tokuhara-addons-advance-donation-v1','{"schema":2,"advances":[],"donations":null}'],
 ['tokuhara-extension-v1','bad JSON'],
 ['tokuhara-extension-v1',{}],
 ['tokuhara-invalid/key','{}'],['tokuhara-invalid.key','{}'],['tokuhara-invalid\u0000key','{}'],['unknown','{}']
])assert.throws(()=>validate({...data,[key]:value}),undefined,key);
assert(eq(data,JSON.parse(original)));
assert(eq({a:1,b:[null,{z:2}]},{b:[null,{z:2}],a:1}));
assert(!eq({a:1},{a:'1'}));
assert(!eq([1,2],[2,1]));
assert(!eq([] ,{}));
assert(!eq({a:1},{a:1,b:2}));
assert(!eq({a:{b:1}},{a:{b:2}}));
assert(!eq(null,{}));
assert(!eq({a:1},Object.create({a:1})));
assert(eq(JSON.parse('{"__proto__":1}'),JSON.parse('{"__proto__":1}')));
assert(!eq(JSON.parse('{"__proto__":1}'),JSON.parse('{"__proto__":2}')));
assert(!eq({...data,'tokuhara-extension-v1':'{"future":false}'},data));
console.log('PASS: backup schema, required keys, invalid records, unknown extension compatibility, exact structural equality and no input mutation');
