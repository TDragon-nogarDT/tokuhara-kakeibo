"""Apply only the reviewed RC12->RC13 static/source delta; no network or data access."""
from pathlib import Path
import sys,hashlib,base64,json,zlib
root=Path(sys.argv[1]).resolve()
bundle=(Path(__file__).resolve().parent/'delta.json.zlib.b64').read_bytes()
assert hashlib.sha256(bundle).hexdigest()=='1fc75dc879ec872dc073ea56a8611f4f0c94d96627093fc5981f49f674d37044'
items=json.loads(zlib.decompress(base64.b64decode(bundle)))
allowed={'payroll-feature.mjs', 'ci/payroll-import/monthly-editor.mjs', 'sw.js', 'ci/payroll-import/check-guarded-app-browser.mjs', 'index.html', 'ci/payroll-import/build-release-candidate.mjs', 'ci/payroll-import/annual-editor.mjs'}
assert {(x["old"],x["new"]) for x in items}=={(n,n) for n in allowed}
assert len(items)==len(allowed)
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
print('PASS: 7 exact reviewed RC13 files reconstructed from RC12')
