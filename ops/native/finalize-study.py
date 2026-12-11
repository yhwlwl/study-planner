import pathlib,subprocess,json,os,hashlib,re
r=pathlib.Path('/home/admin/private-backups/sta-migration-20261211/legacy')
core=['feedback_attachments','feedback_replies','feedback_submissions','ip_geo_cache','study_snapshots','visit_logs']
src=['sudo','docker','run','--rm','--network','host','--memory','128m','--cpus','0.3','--env-file',str(r/'source-db.env'),'postgres:17-alpine']
def run(a,**kw):
 x=subprocess.run(a,stdout=subprocess.PIPE,stderr=subprocess.PIPE,**kw)
 if x.returncode:
  (r/'finalize-error.private.log').write_bytes(x.stderr)
  raise Exception('Migration command failed; private diagnostic log retained')
 return x.stdout
auth=run(src+['psql','-Atq','-c',"select tablename from pg_tables where schemaname='auth' order by tablename"]).decode().splitlines()
assert len(auth)==27
n=run(src+['psql','-Atq','-c',"select count(*) from pg_trigger where tgname='legacy_no_write' and tgenabled='A'"]).decode().strip()
assert int(n)==len(auth)+len(core),'Source authority fence missing'
catalog_query="select jsonb_build_object('buckets',(select coalesce(jsonb_agg(to_jsonb(b)),'[]'::jsonb) from storage.buckets b where id in ('feedback-screenshots','sta-web-images','notice-media')),'objects',(select coalesce(jsonb_agg(to_jsonb(o)),'[]'::jsonb) from storage.objects o where bucket_id in ('feedback-screenshots','sta-web-images','notice-media')));"
catalog=run(src+['psql','-Atq','-v','ON_ERROR_STOP=1','-c',catalog_query]).decode()
json.loads(catalog);(r/'storage-catalog-before-final.private.json').write_bytes((r/'storage-catalog.private.json').read_bytes());(r/'storage-catalog.private.json').write_text(catalog);os.chmod(str(r/'storage-catalog.private.json'),0o600)
shutil_env=r/'environment.private.json'
if not shutil_env.exists():shutil_env.write_bytes((r/'source-environment.private.json').read_bytes());os.chmod(str(shutil_env),0o600)
run(['node',str(r/'tools/backup-storage.mjs'),str(r)],timeout=180)
pw=json.loads(pathlib.Path('/home/admin/private-backups/supabase/migration-baseline-20261210/target/secrets.private.json').read_text())['postgres_password']
native=['sudo','docker','exec','-i','-e','PGPASSWORD='+pw,'score-hybrid-db','psql','-h','127.0.0.1','-p','18820','-U','postgres','-Atq','-v','ON_ERROR_STOP=1','sta_legacy']
assert run(native,input=b'select count(*) from auth.users;').decode().strip()=='0','Native production data already loaded; inspect before retry'
tables=json.loads((r/'restore-catalog.json').read_text())['tables'];public=[x['tablename'] for x in tables if x['schemaname']=='public'];assert len(public)==14
args=src+['pg_dump','--format=custom','--data-only','--no-owner','--no-acl','--table','auth.*','--table','storage.*']
for t in public:args+=['--table','public.'+t]
p=r/'final-source-data.dump.part'
with open(p,'xb') as f:
 os.chmod(str(p),0o600);x=subprocess.run(args,stdout=f,stderr=subprocess.PIPE,timeout=240);f.flush();os.fsync(f.fileno())
 if x.returncode:
  (r/'finalize-error.private.log').write_bytes(x.stderr);raise Exception('Final source snapshot failed')
os.replace(str(p),str(r/'final-source-data.dump'))
code=(r/'tools/restore-data.py').read_text().replace('sta_legacy_stage','sta_legacy').replace('source-data.dump','final-source-data.dump').replace("r/'legacy-data.sql'","r/'final-legacy-data.sql'")
(r/'tools/restore-final-production-data.py').write_text(code)
x=subprocess.run(['python3',str(r/'tools/restore-final-production-data.py')],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=240)
(r/'restore-final-production.log').write_bytes(x.stdout+x.stderr)
assert x.returncode==0,'Production restore failed; private log retained'
selected=[('auth',t) for t in auth]+[('public',t) for t in core]
q="set timezone='UTC';set statement_timeout='90s';"+'\n'.join("copy (select '"+schema+'.'+table+"',encode(extensions.digest(convert_to(to_jsonb(t)::text,'UTF8'),'sha256'),'hex') from "+schema+'."'+table+'" t) to stdout;' for schema,table in selected)
a=run(src+['psql','-Atq','-v','ON_ERROR_STOP=1','-c',q],timeout=180).decode();b=run(native,input=q.encode(),timeout=120).decode()
def fingerprint(raw):
 d={s+'.'+t:[] for s,t in selected}
 for line in raw.splitlines():
  table,h=line.split('\t');assert table in d and re.match('^[a-f0-9]{64}$',h);d[table].append(h)
 return {t:{'rows':len(v),'sha256':hashlib.sha256(('\n'.join(sorted(v))+ ('\n' if v else '')).encode()).hexdigest()} for t,v in d.items()}
left,right=fingerprint(a),fingerprint(b);assert left==right,'Source/native content mismatch'
(r/'final-study-fingerprints.json').write_text(json.dumps({'all_equal':True,'source':left,'native':right},indent=2))
print(json.dumps({'study_auth_tables_equal':len(selected),'business_rows':{t:v['rows'] for t,v in left.items() if t.startswith('public.')},'auth_users':left['auth.users']['rows'],'source_website_tables_still_authoritative':8,'snapshot_sha256':hashlib.sha256((r/'final-source-data.dump').read_bytes()).hexdigest()}))
