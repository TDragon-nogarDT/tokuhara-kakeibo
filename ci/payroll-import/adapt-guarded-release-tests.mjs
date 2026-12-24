// Adapt only generated test harnesses for the guarded build, never public files.
// Keep reviewed unguarded fixtures untouched. Refuse drift rather than silently
// relaxing assertions or tolerating patch fuzz; verify exact before/after bytes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const hashes={
 "ci/check-cloud-read.mjs": [
  "b155d670dfc6d394bb826f89a1c53d58e5a08503a74e4b790d5bc8ce4ae84cb2",
  "5fdea3153581b573198581d7ac8c44a4d018e69583beb250fe46b8a68a9a19c8"
 ],
 "ci/check-cloud-save.mjs": [
  "ab0bdfb58a53d09aa5c768adb5dba76d6472ba25294e34641c786880262ec20f",
  "f1c4bd0f9607780ba3520ade79d417e0207205e47a01f666c450265c219f1e2d"
 ],
 "ci/check-month-cas.mjs": [
  "4aeddd3879509872c326ef75ad5aa31007a2d456913c866af69fe860dab18a66",
  "216aa996d91867a6e8985bef1952ed9428a80efb12c15f9fff22b858b5a0190b"
 ],
 "ci/check-month-save-outcome.mjs": [
  "97fb704de3367ab2fe280fe1642a6d791df5ab2efacaa8bb0ea8a4f1d635fdf0",
  "399d27e0455c0f3d7ccb76ac81998e000bf782c8a1929646dc0a05313f7e02bf"
 ],
 "ci/check-rest-auth.mjs": [
  "6db7fa93c0e8cc70e4659b52fbf79fc51d0cc96b73ffae8de743a85e334de854",
  "150f780e8fe4fb11045168a9aaefcd347d92ad5d45072c353ab164ab2f4eae9d"
 ],
 "ci/check-backup.mjs": [
  "445b838d815a7ded26c1e28cd1ec49b37594ffabf9c443726c03d8eb1e75a187",
  "364b9cf5dd78968314c15f850cb5d073e0511ad25830a940ad2a3b7407ce6cd3"
 ],
 "ci/check-backup-generation.mjs": [
  "dba711c22a7f0fe7082603a14753bbbe0bb7517c4f387e8d53a45f6975183236",
  "743a80738949e0f873b32b94e91434fbce8c424ecc262a85764d8386733d2b67"
 ],
 "ci/payroll-import/check-annual-backup.mjs": [
  "4a67f88c43199bb348d90028702f4cfaacb7d725bf9d5d75a3cd1689a30c3a5a",
  "69648737cedd59fa3936ad95b152a380ec1dfb9d3c499f954f51be96fc47420c"
 ]
};
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
export function adaptGuardedReleaseTests(root){
 const patch=fileURLToPath(new URL('./guarded-regression.patch',import.meta.url));
 for(const [file,[before]] of Object.entries(hashes))assert.equal(digest(path.join(root,file)),before,'Guarded fixture source drift: '+file);
 execFileSync('git',['apply','--check','--whitespace=error',patch],{cwd:root,stdio:'inherit'});
 execFileSync('git',['apply','--whitespace=error',patch],{cwd:root,stdio:'inherit'});
 for(const [file,[,after]] of Object.entries(hashes))assert.equal(digest(path.join(root,file)),after,'Guarded fixture output mismatch: '+file);
}
