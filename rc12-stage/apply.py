"""Apply only the reviewed RC8->RC12 static/source delta; no network or data access."""
from pathlib import Path
import sys,hashlib,base64,json,zlib
root=Path(sys.argv[1]).resolve()
bundle=(Path(__file__).resolve().parent/'delta.json.zlib.b64').read_bytes()
assert hashlib.sha256(bundle).hexdigest()=='58715b985b081c8611babcdb4607eb9626dd8fe03dcb8558bfa1cf16065c47a8'
items=json.loads(zlib.decompress(base64.b64decode(bundle)))
allowed={'index.html','sw.js','payroll-feature.mjs','ci/public-files.mjs','ci/prepare-release-shell.mjs'}|{'ci/payroll-import/'+f for f in ['core.mjs','isolated-worker.mjs','isolated-client.mjs','payroll-form-ui.mjs','check-core.mjs','fixtures.json','check-isolated-browser.mjs','check-monthly-ui.mjs','monthly-editor.mjs','check-isolated-client.mjs','check-release-sandbox-browser.mjs','annual-editor.mjs']}
old_sandbox='payroll-sandbox-fa98e915687ece2e301bb3e29fbdc46e61c97e7f341181a913f3fb0e82874475.html'
new_sandbox='payroll-sandbox-3d55864a6abdbd740ea1f16d41dfd37ec4fa2c4091cb7e139d4833b0555aed82.html'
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
print('PASS: 18 exact reviewed RC12 files reconstructed from pinned RC8')
