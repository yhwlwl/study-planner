"""Restore original ownership after official Storage API materializes native files."""
import json,pathlib,subprocess
r=pathlib.Path('/home/admin/private-backups/sta-migration-20261211/legacy')
rows=json.loads((r/'storage-catalog.private.json').read_text())['objects']
fields=['bucket_id','name','owner','owner_id','created_at','updated_at','user_metadata']
data=json.dumps([{k:o.get(k) for k in fields} for o in rows],ensure_ascii=False)
assert '$migration_owner$' not in data
q="""with original as (select * from jsonb_to_recordset($migration_owner$"""+data+"""$migration_owner$::jsonb) as x(bucket_id text,name text,owner uuid,owner_id text,created_at timestamptz,updated_at timestamptz,user_metadata jsonb)), changed as (update storage.objects o set owner=x.owner,owner_id=x.owner_id,created_at=x.created_at,updated_at=x.updated_at,user_metadata=x.user_metadata from original x where o.bucket_id=x.bucket_id and o.name=x.name returning o.id) select count(*) from changed;"""
pw=json.loads(pathlib.Path('/home/admin/private-backups/supabase/migration-baseline-20261210/target/secrets.private.json').read_text())['postgres_password']
a=['sudo','docker','exec','-i','-e','PGPASSWORD='+pw,'score-hybrid-db','psql','-h','127.0.0.1','-p','18820','-U','postgres','-Atq','-v','ON_ERROR_STOP=1','sta_legacy']
x=subprocess.run(a,input=q.encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE)
(r/'restore-storage-owners.private.log').write_bytes(x.stderr)
assert x.returncode==0 and int(x.stdout.decode().strip())==len(rows),'Storage owner restoration mismatch'
print(json.dumps({'storage_ownership_restored':len(rows),'native_physical_versions_retained':True}))
