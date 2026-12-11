import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root='/home/admin/private-backups/sta-migration-20261211/legacy';
const e=JSON.parse(fs.readFileSync(root+'/runtime.env.json'));assert.equal(e.MIGRATION_MODE,'isolated');
const base=e.SUPABASE_URL;let checks=0;
for(let attempt=0;attempt<40;attempt++){try{const h=await fetch(base+'/healthz');if(h.ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}

async function req(path,{method='GET',body,token=e.SUPABASE_ANON_KEY,service=false,admin='',raw=false,headers={}}={}){
 const h={apikey:service?e.SUPABASE_SERVICE_ROLE_KEY:e.SUPABASE_ANON_KEY,...headers};if(token)h.authorization='Bearer '+(service?e.SUPABASE_SERVICE_ROLE_KEY:token);if(admin)h['x-admin-token']=admin;
 if(body!==undefined&&!raw)h['content-type']='application/json';
 const r=await fetch(base+path,{method,headers:h,body:body===undefined?undefined:raw?body:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(30000)});
 const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}
 checks++;return{r,data};
}
async function ok(path,options){const x=await req(path,options);assert.ok(x.r.ok,JSON.stringify({path,status:x.r.status,error:x.data}));return x.data;}
const seed=Date.now();const email='migration-owner-'+seed+'@example.invalid';const password='MigrationQA-'+crypto.randomUUID();
await ok('/auth/v1/health');
const signup=await ok('/auth/v1/signup',{method:'POST',body:{email,password}});assert.ok(signup.id||signup.user?.id);assert.ok(!signup.access_token);
let mail='';for(let i=0;i<40;i++){if(fs.existsSync(root+'/captured-mail.private.jsonl')){const lines=fs.readFileSync(root+'/captured-mail.private.jsonl','utf8').trim().split('\n').map(JSON.parse);mail=lines.find(x=>x.mail.includes(email))?.mail||'';}if(mail)break;await new Promise(r=>setTimeout(r,100));}assert.ok(mail,'SMTP confirmation was not captured');
mail=mail.replace(/=\r?\n/g,'').replace(/=([A-F0-9]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))).replaceAll('&amp;','&');
const link=mail.match(/https:\/\/score2\.yhwlwl\.xyz\/auth\/v1\/verify[^\s"<>]+/);assert.ok(link,'Confirmation link missing');const verify=new URL(link[0]);const verified=await req(verify.pathname+verify.search,{token:'',headers:{}});assert.equal(verified.r.status,303);checks++;
const login=await ok('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});assert.ok(login.access_token&&login.refresh_token);const owner=login.user.id;
const refreshed=await ok('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:login.refresh_token}});assert.equal(refreshed.user.id,owner);const ownerToken=refreshed.access_token;
const otherEmail='migration-other-'+seed+'@example.invalid';const otherPassword='MigrationQA-'+crypto.randomUUID();
const otherUser=await ok('/auth/v1/admin/users',{method:'POST',service:true,body:{email:otherEmail,password:otherPassword,email_confirm:true}});
const otherLogin=await ok('/auth/v1/token?grant_type=password',{method:'POST',body:{email:otherEmail,password:otherPassword}});const otherToken=otherLogin.access_token;assert.ok(otherUser.id);
const me=await ok('/auth/v1/user',{token:ownerToken});assert.equal(me.id,owner);
await ok('/rest/v1/study_snapshots',{method:'POST',token:ownerToken,body:{user_id:owner,data:{migration_isolated:true},revision:1},headers:{Prefer:'return=representation'}});
assert.equal((await ok('/rest/v1/study_snapshots?select=user_id&user_id=eq.'+owner,{token:ownerToken})).length,1);
assert.equal((await ok('/rest/v1/study_snapshots?select=user_id&user_id=eq.'+owner,{token:otherToken})).length,0);
assert.equal((await ok('/rest/v1/study_snapshots?select=user_id&user_id=eq.'+owner)).length,0);
const visitor=crypto.randomUUID(),guest=crypto.randomBytes(32).toString('hex');
const feedback=await ok('/rest/v1/rpc/submit_guest_feedback',{method:'POST',body:{p_feedback_type:'bug',p_content:'Isolated migration feedback',p_visitor_id:visitor,p_guest_secret:guest}});
assert.ok(typeof feedback==='string');
const history=await ok('/rest/v1/rpc/list_guest_feedback',{method:'POST',body:{p_visitor_id:visitor,p_guest_secret:guest}});assert.ok(history.some(x=>x.id===feedback));
const wrong=await req('/rest/v1/rpc/list_guest_feedback',{method:'POST',body:{p_visitor_id:visitor,p_guest_secret:'incorrect-secret-'.repeat(4)}});assert.ok(!wrong.r.ok||wrong.data.length===0);
const signedFeedback=await ok('/rest/v1/feedback_submissions?select=id',{method:'POST',token:ownerToken,body:{feedback_type:'bug',content:'Isolated signed-in feedback',user_id:owner},headers:{Prefer:'return=representation'}});assert.ok(signedFeedback[0].id);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L9sAAAAASUVORK5CYII=','base64');
const key=owner+'/'+signedFeedback[0].id+'/migration-'+crypto.randomUUID()+'.png';const object='/storage/v1/object/feedback-screenshots/'+key;
await ok(object,{method:'POST',body:png,raw:true,token:ownerToken,headers:{'content-type':'image/png'}});
await ok('/rest/v1/feedback_attachments',{method:'POST',token:ownerToken,body:{feedback_id:signedFeedback[0].id,storage_path:key,file_name:'migration.png',mime_type:'image/png',size_bytes:png.length}});
const sign=await ok('/storage/v1/object/sign/feedback-screenshots/'+key,{method:'POST',token:ownerToken,body:{expiresIn:60}});assert.ok(sign.signedURL);
const file=await fetch(base+'/storage/v1'+sign.signedURL,{signal:AbortSignal.timeout(15000)});assert.equal(file.status,200);assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);checks++;
for(const token of [e.SUPABASE_ANON_KEY,otherToken]){const x=await req('/storage/v1/object/sign/feedback-screenshots/'+key,{method:'POST',token,body:{expiresIn:60}});assert.ok(!x.r.ok);}
assert.equal((await req('/storage/v1/object/public/feedback-screenshots/'+key)).r.status,400);
assert.equal((await req('/functions/v1/mg-admin?action=realtime',{token:''})).r.status,401);
assert.equal((await req('/functions/v1/mg-admin?action=realtime',{token:ownerToken})).r.status,403);
await ok('/auth/v1/admin/users/'+otherUser.id,{method:'PUT',service:true,body:{app_metadata:{feedback_admin:true}}});
const adminStats=await ok('/functions/v1/mg-admin?action=users&limit=2',{token:otherToken});assert.ok(adminStats);
const dbpw=JSON.parse(fs.readFileSync('/home/admin/private-backups/supabase/migration-baseline-20261210/target/secrets.private.json')).postgres_password;
const username='migration_'+seed;const adminPassword=crypto.randomBytes(24).toString('hex');
const sql="insert into public.sta_web_admins(username,password_hash,name,role,permissions) values ('"+username+"',extensions.crypt('"+adminPassword+"',extensions.gen_salt('bf',4)),'Migration QA','admin',array['content','notices']);";
const p=spawnSync('sudo',['docker','exec','-i','-e','PGPASSWORD='+dbpw,'score-hybrid-db','psql','-h','127.0.0.1','-p','18820','-U','postgres','-v','ON_ERROR_STOP=1','-Atq','sta_legacy_stage'],{input:sql,encoding:'utf8'});assert.equal(p.status,0,p.stderr);
const adminLogin=await ok('/rest/v1/rpc/admin_login',{method:'POST',body:{p_user:username,password:adminPassword}});assert.equal(adminLogin.ok,true);const adminToken=adminLogin.token;assert.ok(adminToken,'Admin token field missing');
const profile=await ok('/rest/v1/rpc/admin_me',{method:'POST',admin:adminToken,body:{}});assert.ok(profile);
const noList=await req('/rest/v1/rpc/admin_list',{method:'POST',body:{}});assert.ok(!noList.r.ok);
const form=new FormData();form.set('file',new Blob([png],{type:'image/png'}),'migration.png');
const upload=await ok('/functions/v1/upload-image',{method:'POST',admin:adminToken,raw:true,body:form});assert.equal(upload.ok,true);assert.ok(upload.url.startsWith(e.PUBLIC_ORIGIN));
const picture=await fetch(upload.url.replace(e.PUBLIC_ORIGIN,base),{signal:AbortSignal.timeout(15000)});assert.equal(picture.status,200);assert.deepEqual(Buffer.from(await picture.arrayBuffer()),png);checks++;
const notice=await ok('/rest/v1/rpc/notice_save',{method:'POST',admin:adminToken,body:{p_id:null,p_expected_version:null,p_data:{title:'Isolated migration draft',slug:'migration-'+seed,content:[],status:'draft'}}});assert.equal(notice.ok,true);
await ok('/functions/v1/log-visit',{method:'POST',body:{visitor_id:crypto.randomUUID(),path:'/__migration-isolated',kind:'pageview'}});
await ok('/auth/v1/logout',{method:'POST',token:ownerToken,body:{}});
console.log(JSON.stringify({isolated_checks:checks,auth_signup_confirmation_refresh:true,snapshot_owner_rls:true,feedback_conversation:true,private_file_rls:true,cms_admin_and_upload:true,real_emails_sent:0}));
