"""Apply only the reviewed RC8->RC11 static/source delta; no network or data access."""
from pathlib import Path
import sys,hashlib,base64,json,zlib
root=Path(sys.argv[1]).resolve()
bundle=(Path(__file__).resolve().parent/'delta.json.zlib.b64').read_bytes()
assert hashlib.sha256(bundle).hexdigest()=='5e6bfb64bc3f4a6bfe097c3a67598d1f97fc8ea09b0feef3f556348cee1815ca'
items=json.loads(zlib.decompress(base64.b64decode(bundle)))
allowed={'index.html','sw.js','payroll-feature.mjs','ci/public-files.mjs','ci/prepare-release-shell.mjs'}|{'ci/payroll-import/'+f for f in ['core.mjs','isolated-worker.mjs','isolated-client.mjs','payroll-form-ui.mjs','check-core.mjs','fixtures.json','check-isolated-browser.mjs','check-monthly-ui.mjs','monthly-editor.mjs','check-isolated-client.mjs','check-release-sandbox-browser.mjs']}
old_sandbox='payroll-sandbox-fa98e915687ece2e301bb3e29fbdc46e61c97e7f341181a913f3fb0e82874475.html'
new_sandbox='payroll-sandbox-b7e94550ee180e12b5b387272dbea1792b796bc3ecac86febff254ebbf33c4f3.html'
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
print('PASS: 17 exact reviewed RC11 files reconstructed from pinned RC8')
