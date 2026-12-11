"""Start the prepared, restored production stack without opening the public gate."""
import pathlib,subprocess,json
r=pathlib.Path('/home/admin/private-backups/sta-migration-20261211/legacy')
assert json.loads((r/'runtime.env.json').read_text())['MIGRATION_MODE']=='isolated'
assert json.loads((r/'final-study-fingerprints.json').read_text())['all_equal']
images={'rest':'sha256:6c8187d0e09331ff727b9d5bc74e00b5def75da9e4c233faa0ec9070fb9c460b','auth':'supabase/gotrue:v2.199.0','storage':'supabase/storage-api:v1.98.7'}
for kind,mem,env in [('rest','48m','postgrest.env'),('auth','96m','auth.env'),('storage','224m','storage.env')]:
 a=['sudo','docker','run','-d','--name','sta-legacy-'+kind,'--restart','unless-stopped','--network','host','--memory',mem,'--cpus','0.3','--env-file',str(r/env)]
 if kind=='storage':a+=['-v',str(r/'live-storage-files')+':'+str(r/'live-storage-files')]
 a+=[images[kind]]
 x=subprocess.run(a,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 if x.returncode:
  (r/('launch-'+kind+'.private.log')).write_bytes(x.stderr);raise Exception('Production '+kind+' launch failed; inspect private log before retrying')
 print(json.dumps({'started':'sta-legacy-'+kind}))
subprocess.check_call(['sudo','systemctl','enable','--now','sta-legacy-runtime.service','sta-legacy-gate.service'])
