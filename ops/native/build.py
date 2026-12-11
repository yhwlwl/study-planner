import pathlib,json,hashlib,shutil,re,os
r=pathlib.Path('/home/admin/private-backups/sta-migration-20261211/legacy');out=r/'runtime';out.mkdir(exist_ok=True);here=pathlib.Path(__file__).parent
shutil.copyfile(here/'main.ts',out/'main.ts')
manifest=[]
source=pathlib.Path('/home/admin/private-backups/supabase/migration-baseline-20261210/platform-source/functions')
for slug in ['log-visit','upload-image','mg-admin','mg-geo-backfill-once']:
 d=json.loads((source/(slug+'.json')).read_text());folder=out/'functions'/slug;folder.mkdir(parents=True,exist_ok=True)
 for f in d['files']:
  rel=pathlib.PurePosixPath(f['name']);assert not rel.is_absolute() and '..' not in rel.parts
  if rel.parts[0]==slug:rel=pathlib.PurePosixPath(*rel.parts[1:])
  target=folder/rel;target.parent.mkdir(parents=True,exist_ok=True);sdk=os.path.relpath(out/'sdk.ts',target.parent).replace(os.sep,'/');body=f['content'].replace('npm:@supabase/supabase-js@2',sdk);body=body.replace('auth:{persistSession:true,autoRefreshToken:true}',"auth:{persistSession:true,autoRefreshToken:true,storageKey:'sb-kdwpmcdxapwecbfrvqtm-auth-token'}");target.write_text(body)
 manifest.append({'slug':slug,'version':d['version'],'verify_jwt':d['verify_jwt'],'entry':'functions/'+slug+'/index.ts','source_files':{f['name']:hashlib.sha256(f['content'].encode()).hexdigest() for f in d['files']}})
(out/'sdk.ts').write_text('export * from "npm:@supabase/supabase-js@2.101.0";\n')
(out/'manifest.json').write_text(json.dumps(manifest))
(out/'boot.ts').write_text("const e=JSON.parse(await Deno.readTextFile(new URL('../runtime.env.json',import.meta.url)));for(const[k,v]of Object.entries(e))Deno.env.set(k,String(v));await import('./main.ts');\n")
print(json.dumps({'legacy_runtime_built':True,'functions':[{k:v for k,v in d.items() if k in ['slug','version']} for d in manifest]}))
