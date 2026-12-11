"""Restore the captured auth/business data; retain only the three relevant buckets."""
import pathlib,subprocess,json,re,os
r=pathlib.Path('/home/admin/private-backups/sta-migration-20261211/legacy');buckets={b'feedback-screenshots',b'sta-web-images',b'notice-media'}
a=['sudo','docker','run','--rm','--memory','128m','--cpus','0.3','-v',str(r)+':/backup:ro','postgres:17-alpine','pg_restore','--data-only','--no-owner','--no-acl','--disable-triggers','--superuser','postgres','--file','-','/backup/source-data.dump']
x=subprocess.Popen(a,stdout=subprocess.PIPE,stderr=open(r/'decode-data.log','wb'));p=r/'legacy-data.sql';f=open(p,'xb');os.chmod(str(p),0o600);current=None;index=None;counts={};skipped=0
for line in x.stdout:
 if current is not None:
  if line==b'\\.\n':f.write(line);current=None;index=None;continue
  if index is not None and line.rstrip(b'\n').split(b'\t')[index] not in buckets:skipped+=1;continue
  counts[current]=counts.get(current,0)+1;f.write(line);continue
 m=re.match(rb'^COPY ([\w".]+) \(([^)]+)\) FROM stdin;\n$',line)
 if m:
  current=m.group(1).decode().replace('"','');cols=[c.strip().replace('"','') for c in m.group(2).decode().split(',')]
  if current=='storage.buckets':index=cols.index('id')
  elif current.startswith('storage.') and 'bucket_id' in cols:index=cols.index('bucket_id')
  counts.setdefault(current,0)
 f.write(line)
f.flush();os.fsync(f.fileno());f.close()
assert x.wait()==0,'Archive decoding failed'
pw=json.loads(pathlib.Path('/home/admin/private-backups/supabase/migration-baseline-20261210/target/secrets.private.json').read_text())['postgres_password']
with open(p,'rb') as source:
 x=subprocess.run(['sudo','docker','exec','-i','-e','PGPASSWORD='+pw,'score-hybrid-db','psql','-h','127.0.0.1','-p','18820','-U','postgres','-d','sta_legacy_stage','--single-transaction','-v','ON_ERROR_STOP=1','-q'],stdin=source,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180)
(r/'restore-data.log').write_bytes(x.stderr)
print(json.dumps({'data_restored':x.returncode==0,'rows':counts,'unrelated_storage_rows_excluded':skipped,'error':x.stderr.decode()[:1400]}))
if x.returncode:raise SystemExit(x.returncode)
