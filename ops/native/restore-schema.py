"""Restore only non-Score business schemas and preserve their actual grants/RLS."""
import pathlib,json,re,subprocess,collections
ROOT=pathlib.Path('/home/admin/private-backups/sta-migration-20261211/legacy')
catalog=json.loads((ROOT/'restore-catalog.json').read_text())
tables={v['tablename'] for v in catalog['tables'] if v['schemaname']=='public'}
indexes={v['indexname'] for v in catalog['legacy_indexes']}
assert len(tables)==14
source=(ROOT/'schema.toc').read_text().splitlines();kept=[];unknown=[]
legacyfunc=lambda name:not name.startswith(('st_','score_','claim_score_tracker_'))
def choose(d):
 if d.startswith(('COMMENT ','DEFAULT ACL ')):return False
 if re.match(r'(?:SCHEMA -|ACL - SCHEMA) (?:auth|public|storage) ',d):return True
 m=re.match(r'(.+?) (auth|storage) (.+)',d)
 if m:return 'score_tracker_vision_samples_server_only' not in d
 m=re.match(r'(.+?) public (.+)',d)
 if not m:return False
 kind,tail=m.groups();first=tail.split()[0]
 if kind=='FUNCTION':return legacyfunc(first.split('(')[0])
 if kind=='ACL':
  if tail.startswith('FUNCTION '):return legacyfunc(tail.split()[1].split('(')[0])
  if tail.startswith('COLUMN '):return tail.split()[1].split('.')[0].strip(chr(34)) in tables
  if tail.startswith('TABLE '):return tail.split()[1] in tables
  if tail.startswith('SEQUENCE '):return any(tail.split()[1].startswith(t+'_') for t in tables)
  return False
 if kind=='INDEX':return first in indexes
 if kind in ('SEQUENCE','SEQUENCE OWNED BY'):return any(first.startswith(t+'_') for t in tables)
 if kind in ('TABLE','DEFAULT','CONSTRAINT','FK CONSTRAINT','ROW SECURITY','POLICY','TRIGGER'):return first in tables
 if not first.startswith(('st_','score_')):unknown.append(d)
 return False
for line in source:
 if line.startswith(';') or not line:kept.append(line);continue
 d=re.sub(r'^\d+;\s+\d+\s+\d+\s+','',line)
 if choose(d):kept.append(line)
assert not unknown,unknown
(ROOT/'legacy-schema.toc').write_text('\n'.join(kept)+'\n')
pw=json.loads(pathlib.Path('/home/admin/private-backups/supabase/migration-baseline-20261210/target/secrets.private.json').read_text())['postgres_password']
def sql(q,db='postgres'):
 x=subprocess.run(['sudo','docker','exec','-i','-e','PGPASSWORD='+pw,'score-hybrid-db','psql','-h','127.0.0.1','-p','18820','-U','postgres','-v','ON_ERROR_STOP=1','-Atq',db],input=q.encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 if x.returncode:raise Exception(x.stderr.decode()[:1600])
 return x.stdout.decode()
assert not sql("select 1 from pg_database where datname='sta_legacy_stage';").strip(),'Database already exists; inspect before restoring'
sql('create database sta_legacy_stage;')
sql('create schema extensions;create extension pgcrypto with schema extensions;create extension "uuid-ossp" with schema extensions;create extension pg_trgm with schema extensions;drop schema public;','sta_legacy_stage')
a=['sudo','docker','run','--rm','--network','host','--memory','128m','--cpus','0.3','-e','PGPASSWORD='+pw,'-v',str(ROOT)+':/backup:ro','postgres:17-alpine','pg_restore','-h','127.0.0.1','-p','18820','-U','postgres','-d','sta_legacy_stage','--no-owner','--exit-on-error','--use-list','/backup/legacy-schema.toc','/backup/source-schema.dump']
x=subprocess.run(a,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120);(ROOT/'restore-schema.log').write_bytes(x.stderr)
print(json.dumps({'schema_restored':x.returncode==0,'retained_objects':sum(bool(s) and not s.startswith(';') for s in kept),'business_tables':len(tables),'error':x.stderr.decode()[:2200]}))
if x.returncode:raise SystemExit(x.returncode)
