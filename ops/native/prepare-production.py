import pathlib,subprocess,json,os,shutil
r=pathlib.Path('/home/admin/private-backups/sta-migration-20261211/legacy')
auth=(r/'auth.production.env').read_text().replace('/sta_legacy_stage','/sta_legacy')
code=(r/'tools/configure.py').read_text().replace('sta_legacy_stage','sta_legacy')
p=r/'tools/configure-production.py';p.write_text(code)
x=subprocess.run(['python3',str(p)],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
(r/'configure-production.log').write_bytes(x.stdout+x.stderr)
assert x.returncode==0,'Production configuration failed; private log retained'
(r/'auth.env').write_text(auth);os.chmod(str(r/'auth.env'),0o600)
s=(r/'storage.env').read_text().replace(str(r/'storage-files'),str(r/'live-storage-files'))
(r/'storage.env').write_text(s);os.chmod(str(r/'storage.env'),0o600)
(r/'live-storage-files').mkdir(exist_ok=True)
subprocess.check_call(['python3',str(r/'tools/build.py')])
print(json.dumps({'production_configuration_ready':True,'auth_database':'sta_legacy','storage_separate_from_qa':True,'mode':'isolated'}))
