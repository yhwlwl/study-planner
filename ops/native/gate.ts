const root='/home/admin/private-backups/sta-migration-20261211/legacy';
const source='https://kdwpmcdxapwecbfrvqtm.supabase.co';
const tables=new Set(['feedback_attachments','feedback_replies','feedback_submissions','ip_geo_cache','sta_web_admin_audit_logs','sta_web_admin_sessions','sta_web_admins','sta_web_notice_revisions','sta_web_notices','sta_web_site_content','sta_web_site_content_revisions','sta_web_visit_logs','study_snapshots','visit_logs']);
const functions=new Set(['log-visit','upload-image','mg-admin','mg-geo-backfill-once']);
const sourceSta=(path:string)=>path.startsWith('/rest/v1/sta_web_')||/^\/functions\/v1\/(log-visit|upload-image)\/?$/.test(path)||path.includes('/sta-web-images/')||(/^\/rest\/v1\/rpc\//.test(path)&&!/^\/rest\/v1\/rpc\/(mg_|ip_geo_|submit_guest_feedback|list_guest_feedback|mark_guest_feedback_replies_read|reply_to_guest_feedback)/.test(path));
let active=0;
function cors(req:Request,h=new Headers()){h.set('access-control-allow-origin',req.headers.get('origin')||'*');h.set('access-control-allow-methods','GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS');h.set('access-control-allow-headers',req.headers.get('access-control-request-headers')||'authorization,apikey,content-type,x-client-info,x-admin-token,prefer,range,accept-profile,content-profile,x-upsert');h.set('access-control-expose-headers','content-range,range,etag');h.set('vary','Origin');return h;}
Deno.serve({hostname:'127.0.0.1',port:18851},async req=>{
 const u=new URL(req.url);
 const state=JSON.parse(await Deno.readTextFile(root+'/phase.json'));
 if(u.pathname==='/healthz')return Response.json({ok:true,study:state.study,sta:state.sta,active},{headers:cors(req)});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors(req)});
 const f=u.pathname.match(/^\/functions\/v1\/([^/]+)\/?$/);
 const rest=u.pathname.match(/^\/rest\/v1\/([^/]+)\/?$/);
 const allowed=!!(f&&functions.has(f[1]))||!!(rest&&tables.has(rest[1]))||/^\/rest\/v1\/rpc\/[a-z_][a-z0-9_]*\/?$/.test(u.pathname)||u.pathname.startsWith('/auth/v1/')||u.pathname.startsWith('/storage/v1/');
 if(!allowed)return new Response(null,{status:404,headers:cors(req)});
 const phase=sourceSta(u.pathname)?state.sta:state.study;
 if(phase==='maintenance')return Response.json({error:'Migration finishing; retry shortly'},{status:503,headers:cors(req,new Headers({'retry-after':'10'}))});
 if(!['source','native'].includes(phase))return new Response(null,{status:503,headers:cors(req)});
 active++;let released=false;const release=()=>{if(!released){released=true;active--;}};
 try{
  const h=new Headers(req.headers);h.delete('host');h.delete('x-sta-gateway-key');
  const r=await fetch((phase==='native'?'http://127.0.0.1:18845':source)+u.pathname+u.search,{method:req.method,headers:h,body:['GET','HEAD'].includes(req.method)?undefined:req.body,redirect:'manual',signal:AbortSignal.timeout(120000)});
  const out=cors(req,new Headers(r.headers));out.delete('content-encoding');out.delete('content-length');out.set('cache-control','private, no-store');
  if(!r.body){release();return new Response(null,{status:r.status,headers:out});}
  const reader=r.body.getReader();
  return new Response(new ReadableStream({async pull(c){try{const x=await reader.read();if(x.done){release();c.close();}else c.enqueue(x.value);}catch(e){release();c.error(e);}},async cancel(reason){await reader.cancel(reason);release();}}),{status:r.status,headers:out});
 }catch{release();return Response.json({error:'Service temporarily unavailable'},{status:503,headers:cors(req)});}
});