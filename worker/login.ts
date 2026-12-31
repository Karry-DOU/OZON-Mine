import {pbkdf2Sync, timingSafeEqual, randomBytes, createHash} from 'node:crypto';

type Env = {DB?: D1Database; LEDGER_OWNER_EMAIL?: string; LOGIN_SETUP_SECRET?: string};
type Account = {email:string; subject:string; digest:string; disabled:number};
const cookie='__Host-kroom';
const ttl=8*3600;
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const normalize=(s:string)=>s.trim().toLowerCase();
const valid=(email:string)=>email.length<=254 && /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email);
const equal=(a:string,b:string)=>timingSafeEqual(Buffer.from(sha(a)),Buffer.from(sha(b)));
function hash(password:string,salt=randomBytes(16).toString('hex')){
  return salt+':'+pbkdf2Sync(password,salt,600000,32,'sha256').toString('hex');
}
const secure={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const redirect=(location:string,token?:string)=>new Response(null,{status:303,headers:{...secure,Location:location,
  ...(token===undefined?{}:{'Set-Cookie':cookie+'='+token+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age='+(token?ttl:0)})}});
const emailField='<label>账号邮箱<input type="email" autocomplete="username" name="email" required maxlength="254"></label>';
const passwordField=(fresh=false)=>'<label>'+(fresh?'新密码（至少 12 位）':'密码')+'<input type="password" name="password" autocomplete="'+(fresh?'new':'current')+'-password" minlength="12" maxlength="128" required></label>';
function screen(title:string,body:string,error=''){
  return new Response(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · K-Room</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:18px;background:linear-gradient(#8badca22 1px,transparent 1px),linear-gradient(90deg,#8badca22 1px,transparent 1px),linear-gradient(145deg,#e1efff,#f8fbff 55%,#ddeeff);background-size:36px 36px,36px 36px,auto;color:#172e49;font:16px system-ui,sans-serif}
main{width:min(100%,410px);min-width:0;padding:clamp(20px,6vw,34px);background:#ffffffdc;border:1px solid white;backdrop-filter:blur(14px);box-shadow:0 10px 38px #193d651a;border-radius:26px}b{display:inline-grid;place-items:center;background:#193951;color:white;border-radius:12px;width:40px;height:40px;font-size:24px;margin-right:10px}h1{font-size:24px;margin:24px 0 16px}form,label{display:grid;gap:8px;min-width:0}form{gap:16px}label,summary{font-size:14px;font-weight:600}input,button{width:100%;min-width:0;font:inherit;font-size:16px;padding:12px;border-radius:12px;border:1px solid #c2d4e7}button{background:#195eaa;color:white;border:none;cursor:pointer}a,summary{color:#165eac;cursor:pointer}details,hr{border:0;border-top:1px solid #dfe9f2;margin:18px 0;padding-top:14px}summary{overflow-wrap:anywhere}details form{margin-top:14px}p{color:#ab2929}</style></head>
<body><main><b>K</b> K-Room · OZON 工作台<h1>${title}</h1>${error?'<p role="alert">'+error+'</p>':''}${body}</main></body></html>`,{headers:{...secure,'Content-Type':'text/html;charset=utf-8'}});
}
const login=(error='')=>screen('登录工作台','<form method="post" action="/auth/login">'+emailField+passwordField()+'<button>登录</button></form>',error);
const setup=(error='')=>screen('初始化管理员','<form method="post" action="/auth/setup">'+emailField+'<label>初始化密钥<input type="password" name="secret" required autocomplete="off"></label>'+passwordField(true)+'<button>创建管理员</button></form>',error);

let ready:Promise<unknown>|undefined;
function ensure(db:D1Database){
  return ready??=db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS wb_users(email TEXT PRIMARY KEY,subject TEXT UNIQUE NOT NULL,digest TEXT NOT NULL,disabled INTEGER NOT NULL DEFAULT 0)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wb_sessions(id TEXT PRIMARY KEY,email TEXT NOT NULL,expires INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wb_attempts(id TEXT PRIMARY KEY,hits INTEGER NOT NULL,expires INTEGER NOT NULL)')
  ]).catch(e=>{ready=undefined;throw e});
}
async function manage(db:D1Database,owner:string,error=''){
  const rows=(await db.prepare('SELECT email,disabled FROM wb_users WHERE email<>? ORDER BY email').bind(owner).all<Account>()).results;
  return screen('登录账号管理','<a href="/">返回工作台</a><hr><form action="/auth/create" method="post">'+emailField+passwordField(true)+'<button>创建员工账号</button></form>'+
    rows.filter(r=>valid(r.email)).map(r=>`<details><summary>${r.email} · ${r.disabled?'已停用':'正常'}</summary>
    <form method="post" action="/auth/reset"><input type="hidden" name="email" value="${r.email}">${passwordField(true)}<button>重置密码</button></form>
    <form method="post" action="/auth/${r.disabled?'enable':'disable'}"><input type="hidden" name="email" value="${r.email}"><button>${r.disabled?'启用':'停用'}</button></form></details>`).join(''),error);
}
async function limit(db:D1Database,key:string,max:number,now:number){
 const row=await db.prepare('INSERT INTO wb_attempts VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET hits=hits+1 RETURNING hits')
   .bind(sha(key+':'+Math.floor(now/900000)),now+900000).first<{hits:number}>();
 return !row||row.hits>max;
}
export async function gate(req:Request,env:Env):Promise<Request|Response>{
 const url=new URL(req.url),path=url.pathname,post=req.method==='POST',headers=new Headers(req.headers);
 if(path==='/api/ledger-clock'){
  if(!post||headers.has('cookie')||headers.has('origin')||
    [...headers.keys()].some(k=>k.startsWith('oai-authenticated-')||k.startsWith('x-workbench-')))
   return Response.json({error:'仅允许后台任务访问'},{status:403});
  return req;
 }
 const upstream=headers.has('oai-authenticated-user-id')||headers.has('oai-authenticated-user-email');
 for(const key of [...headers.keys()])if(key.startsWith('oai-authenticated-')||key.startsWith('x-workbench-'))headers.delete(key);
 const token=req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-kroom=([a-f0-9]{64})(?:;|$)/)?.[1];
 // Machine endpoints keep their own signature/ticket verification.
 if(post&&!upstream&&!token&&!headers.has('origin')&&['/api/python-sync','/api/price-clock','/api/ad-clock'].includes(path))return new Request(req,{headers});
 const db=env.DB,owner=normalize(env.LEDGER_OWNER_EMAIL||'');
 const deny=(status=403)=>Response.json({error:status===401?'请先登录':'无法访问'},{status,headers:secure});
 if(!db||!valid(owner))return deny(503);
 if(!['GET','HEAD'].includes(req.method)&&(!post||headers.get('origin')!==url.origin))return deny();
 await ensure(db);
 const now=Date.now();
 const user=token?await db.prepare('SELECT u.email,u.subject FROM wb_sessions s JOIN wb_users u ON u.email=s.email WHERE s.id=? AND s.expires>? AND u.disabled=0').bind(sha(token),now).first<Account>():null;
 const account=(email:string)=>db.prepare('SELECT * FROM wb_users WHERE email=?').bind(email).first<Account>();
 if(path.startsWith('/auth/')){
   if(!post){
     if(path==='/auth/login')return user?redirect('/'):login();
     if(path==='/auth/setup'&&env.LOGIN_SETUP_SECRET&&!(await account(owner)))return setup();
     if(path==='/auth/accounts'&&user?.email===owner)return manage(db,owner);
     return deny();
   }
   if(path==='/auth/logout'){
     if(token)await db.prepare('DELETE FROM wb_sessions WHERE id=?').bind(sha(token)).run();
     return redirect('/auth/login','');
   }
   if(!headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||!req.body)return deny();
   const reader=req.body.getReader(),bytes=new Uint8Array(4096);
   let size=0;
   while(true){
     const {done,value}=await reader.read();
     if(done)break;
     if(size+value.length>bytes.length){void reader.cancel();return deny(413)}
     bytes.set(value,size);size+=value.length;
   }
   const form=new URLSearchParams(new TextDecoder().decode(bytes.subarray(0,size))),email=normalize(String(form.get('email')??'')),pwd=String(form.get('password')??'');
   const good=pwd.length>=12&&pwd.length<=128;
   if(path==='/auth/login'||path==='/auth/setup'){
     if(!valid(email)||!good)return login('请检查邮箱和密码长度');
     if(await limit(db,'ip:'+headers.get('cf-connecting-ip'),40,now)||await limit(db,'email:'+email,8,now))return login('尝试过多，请在 15 分钟后重试');
     await db.batch([db.prepare('DELETE FROM wb_sessions WHERE expires<=?').bind(now),db.prepare('DELETE FROM wb_attempts WHERE expires<=?').bind(now)]);
     if(path==='/auth/setup'){
       if(email!==owner||!env.LOGIN_SETUP_SECRET||env.LOGIN_SETUP_SECRET.length<32||!equal(env.LOGIN_SETUP_SECRET,String(form.get('secret')||''))||await account(owner))return deny();
       const exists=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='monitor_state'").first();
       const legacy=exists&&await db.prepare('SELECT value FROM monitor_state WHERE key=?').bind('workspace-owner:'+encodeURIComponent(owner)).first<{value:string}>();
       const subject=legacy?JSON.parse(legacy.value).subjectId:crypto.randomUUID();
       if(!subject||typeof subject!=='string')return deny();
       await db.prepare('INSERT INTO wb_users(email,subject,digest) VALUES(?,?,?)').bind(owner,subject,hash(pwd)).run();
       return redirect('/auth/login');
     }
     const u=await account(email);
     const digest=hash(pwd,u?.digest.split(':')[0]||'0'.repeat(32));
     if(!equal(digest,u?.digest||'')||!u||u.disabled)return login('账号或密码错误，或账号已停用');
     const id=randomBytes(32).toString('hex');
     const result=await db.prepare('INSERT INTO wb_sessions SELECT ?,email,? FROM wb_users WHERE email=? AND disabled=0 AND digest=?').bind(sha(id),now+ttl*1000,email,digest).run();
     return result.meta.changes===1?redirect('/',id):deny();
   }
   if(user?.email!==owner||!valid(email)||email===owner)return deny();
   if(path==='/auth/create'||path==='/auth/reset'){
     if(!good)return manage(db,owner,'密码需为 12 至 128 位');
     if(path==='/auth/create'){
       if(await account(email))return manage(db,owner,'账号已存在');
       await db.prepare('INSERT INTO wb_users(email,subject,digest) VALUES(?,?,?)').bind(email,crypto.randomUUID(),hash(pwd)).run();
       return redirect('/auth/accounts');
     }
   }else if(!['/auth/disable','/auth/enable'].includes(path))return deny();
   await db.batch([path==='/auth/reset'?db.prepare('UPDATE wb_users SET digest=? WHERE email=?').bind(hash(pwd),email):
     db.prepare('UPDATE wb_users SET disabled=? WHERE email=?').bind(Number(path==='/auth/disable'),email),
     db.prepare('DELETE FROM wb_sessions WHERE email=?').bind(email)]);
   return redirect('/auth/accounts');
 }
 if(!user)return path.startsWith('/api/')||post?deny(401):redirect('/auth/login');
 headers.set('x-workbench-owner',user.email===owner?'1':'0');
 headers.set('x-workbench-id',user.subject);
 headers.set('x-workbench-email',user.email);
 return new Request(req,{headers});
}
