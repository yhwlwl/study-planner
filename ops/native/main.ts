type Handler=(req:Request)=>Response|Promise<Response>;
const root=new URL('../',import.meta.url);
const e=JSON.parse(await Deno.readTextFile(new URL('runtime.env.json',root)));
const source=JSON.parse(await Deno.readTextFile(new URL('source-environment.private.json',root)));
const sourceOrigin=source.SUPABASE_URL;
const secrets=JSON.parse(await Deno.readTextFile(new URL('native-secrets.private.json',root)));
const anon=e.SUPABASE_ANON_KEY,service=e.SUPABASE_SERVICE_ROLE_KEY;
const values=(value:unknown):string[]=>{if(typeof value!=='string')return[];try{return Object.values(JSON.parse(value)).filter(x=>typeof x==='string') as string[];}catch{return[value];}};
const anonKeys=new Set([anon,source.SUPABASE_ANON_KEY,...values(source.SUPABASE_PUBLISHABLE_KEYS)]);
const serviceKeys=new Set([service,source.SUPABASE_SERVICE_ROLE_KEY,...values(source.SUPABASE_SECRET_KEYS)]);
const rawFetch=globalThis.fetch.bind(globalThis);
if(e.MIGRATION_MODE!=='native')globalThis.fetch=((input:string|URL|Request,init?:RequestInit)=>{const u=new URL(input instanceof Request?input.url:String(input));if(!['127.0.0.1','localhost'].includes(u.hostname))throw Error('External calls disabled during isolated validation');return rawFetch(input,init);}) as typeof fetch;
const pending=new Set<Promise<unknown>>();(globalThis as Record<string,unknown>).EdgeRuntime={waitUntil(p:Promise<unknown>){pending.add(p);p.catch(()=>console.error('legacy_background_failed')).finally(()=>pending.delete(p));}};
const serve=Deno.serve;const handlers=new Map<string,Handler>();const manifest=JSON.parse(await Deno.readTextFile(new URL('manifest.json',import.meta.url)));
try{for(const item of manifest){let h:Handler|undefined;(Deno as unknown as {serve:unknown}).serve=(...args:unknown[])=>{h=args.find(x=>typeof x==='function') as Handler;return{finished:new Promise(()=>{}),shutdown:async()=>{},ref(){},unref(){}};};await import(new URL(item.entry,import.meta.url).href);if(!h)throw Error('Legacy handler missing');handlers.set(item.slug,h);}}finally{(Deno as unknown as {serve:unknown}).serve=serve;}
function normalize(request:Request){const h=new Headers(request.headers);const key=h.get('apikey')||'';const bearer=(h.get('authorization')||'').replace(/^Bearer\s+/i,'');const mapped=serviceKeys.has(bearer)?service:anonKeys.has(bearer)?anon:bearer||(serviceKeys.has(key)?service:anonKeys.has(key)?anon:'');if(mapped)h.set('authorization','Bearer '+mapped);h.delete('host');return{h,key,token:mapped,validKey:anonKeys.has(key)||serviceKeys.has(key)};}
const from64=(v:string)=>Uint8Array.from(atob(v.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-v.length%4)%4)),c=>c.charCodeAt(0));
async function validToken(token:string){if(token===anon||token===service)return true;try{if(token.length>32768)return false;const[a,b,c,...extra]=token.split('.');if(extra.length||!c)return false;const head=JSON.parse(new TextDecoder().decode(from64(a)));const claims=JSON.parse(new TextDecoder().decode(from64(b)));if(!(claims.exp>Date.now()/1000))return false;const data=new TextEncoder().encode(a+'.'+b);if(head.alg==='HS256'){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(secrets.jwt_secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);return await crypto.subtle.verify('HMAC',k,from64(c),data);}const jwks=JSON.parse(source.SUPABASE_JWKS||'{"keys":[]}');const k=jwks.keys.find((x:JsonWebKey&{kid:string})=>x.kid===head.kid);if(!k||head.alg!=='ES256'||k.kty!=='EC'||k.crv!=='P-256')return false;const key=await crypto.subtle.importKey('jwk',k,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,from64(c),data);}catch{return false;}}
let active=0;
const server=serve({hostname:'127.0.0.1',port:Number(e.PORT)},async req=>{
 active++;
 try{
  const u=new URL(req.url);if(u.pathname==='/healthz')return Response.json({ok:true,mode:e.MIGRATION_MODE,functions:handlers.size,active:active-1,pending:pending.size});
  const n=normalize(req);let response:Response;
  const prefixes:[string,string][]=[['/rest/v1','http://127.0.0.1:18846'],['/auth/v1','http://127.0.0.1:18847'],['/storage/v1','http://127.0.0.1:18848']];
  const proxy=prefixes.find(([p])=>u.pathname.startsWith(p+'/'));
  if(proxy){
   const open=u.pathname.startsWith('/storage/v1/object/public/')||u.pathname.startsWith('/storage/v1/object/sign/')||u.pathname==='/auth/v1/verify'||u.pathname.startsWith('/auth/v1/.well-known/');
   if(!open&&!n.validKey&&!await validToken(n.token))return Response.json({message:'Invalid API credentials'},{status:401});
   const h=n.h;if(proxy[0]==='/auth/v1')h.set('x-forwarded-host',new URL(e.PUBLIC_ORIGIN).host);
   response=await fetch(proxy[1]+u.pathname.slice(proxy[0].length)+u.search,{method:req.method,headers:h,body:['GET','HEAD'].includes(req.method)?undefined:req.body,redirect:'manual'});
  }else{
   const slug=u.pathname.replace(/^\/functions\/v1\//,'').replace(/\/$/,'');const h=handlers.get(slug);if(!h)return new Response(null,{status:404});
   if(manifest.find((x:{slug:string})=>x.slug===slug)?.verify_jwt&&!await validToken(n.token))return new Response(null,{status:401});
   response=await h(new Request(req.url,{method:req.method,headers:n.h,body:['GET','HEAD'].includes(req.method)?undefined:req.body}));
  }
  const type=response.headers.get('content-type')||'';
  if(type.includes('application/json')||type.includes('text/html')){const body=await response.text();const h=new Headers(response.headers);h.delete('content-length');h.delete('content-encoding');return new Response(body.replaceAll(e.SUPABASE_URL,e.PUBLIC_ORIGIN).replaceAll(sourceOrigin+'/storage/v1/',e.PUBLIC_ORIGIN+'/storage/v1/'),{status:response.status,headers:h});}
  return response;
 }catch(error){console.error('legacy_request_failed',error instanceof Error?error.name:'Unknown');return Response.json({error:'Service unavailable'},{status:503});}
 finally{active--;}
});
Deno.addSignalListener('SIGTERM',async()=>{await server.shutdown();await Promise.allSettled([...pending]);Deno.exit();});
