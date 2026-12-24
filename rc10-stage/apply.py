"""Apply only the reviewed RC8->RC10 static/source delta; no network or data access."""
from pathlib import Path
import sys,hashlib,base64,json,zlib
root=Path(sys.argv[1]).resolve()
bundle=(Path(__file__).resolve().parent/'delta.json.zlib.b64').read_bytes()
assert hashlib.sha256(bundle).hexdigest()=='6567da14feac782a7663731dbe6c3a1b2d1dd0e9eebb3bca46ab6a995120240f'
items=json.loads(zlib.decompress(base64.b64decode(bundle)))
allowed={'index.html','sw.js','payroll-feature.mjs','ci/public-files.mjs','ci/prepare-release-shell.mjs'}|{'ci/payroll-import/'+f for f in ['core.mjs','isolated-worker.mjs','isolated-client.mjs','payroll-form-ui.mjs','check-core.mjs','fixtures.json','check-isolated-browser.mjs','check-monthly-ui.mjs']}
old_sandbox='payroll-sandbox-fa98e915687ece2e301bb3e29fbdc46e61c97e7f341181a913f3fb0e82874475.html'
new_sandbox='payroll-sandbox-86f7ed0747ba0962b2af120ec0b2dee5ff138c25411c3be43f04b05fe9b8694b.html'
assert {(x['old'],x['new']) for x in items}=={(n,n) for n in allowed}|{(old_sandbox,new_sandbox)}
assert len(items)==len(allowed)+1
updates=[]
for x in items:
    a=root/x['old']; b=root/x['new']
    assert a.is_file() and not a.is_symlink() and (a==b or not b.exists())
    old=a.read_bytes()
    assert hashlib.sha256(old).hexdigest()==x['old_sha256'],f"Base differs: {x['old']}"
    parts=[]
    for op in x['ops']:
        if isinstance(op,str):
            parts.append(base64.b64decode(op,validate=True))
        else:
            start,size=op
            assert type(start)==type(size)==int and 0<=start<len(old) and 0<size<=len(old)-start
            parts.append(old[start:start+size])
    new=b''.join(parts)
    assert hashlib.sha256(new).hexdigest()==x['new_sha256'],f"Result differs: {x['new']}"
    updates.append((a,b,new))
for a,b,new in updates:
    b.write_bytes(new)
    if a!=b:a.unlink()
print('PASS: 14 exact reviewed RC10 files reconstructed from pinned RC8')
