import {Miniflare} from './worker-test-runtime.mjs';
import {readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const owner='owner@example.invalid',staff='employee@example.invalid',secret=randomUUID(),password=randomUUID();
const files=readdirSync('dist/server',{recursive:true}).filter(x=>x.endsWith('.js')&&x!=='index.js');
const modules=['index.js',...files].map(x=>({type:'ESModule',path:'dist/server/'+x.replaceAll('\\','/')}));
const mf=new Miniflare({modules,outboundService(){throw Error('Unexpected network request in login test')},compatibilityFlags:['nodejs_compat'],compatibilityDate:'2025-10-01',d1Databases:['DB'],bindings:{LEDGER_OWNER_EMAIL:owner,LOGIN_SETUP_SECRET:secret}});
const origin='https://test.invalid';
async function call(path,cookie='',form,extra={}){
 const r=await mf.dispatchFetch(origin+path,{redirect:'manual',headers:{cookie,origin,...extra},...form?{method:'POST',body:new URLSearchParams(form)}:{}});
 if(r.status>=500)throw Error((await r.text()).slice(0,400));
 return r;
}
async function login(email,pwd=password){
 const r=await call('/auth/login','',{email,password:pwd});
 assert.equal(r.status,303);
 const c=r.headers.get('set-cookie');
 assert.match(c,/HttpOnly; Secure; SameSite=Lax/);
 return c.split(';')[0];
}
try{
 const db=await mf.getD1Database('DB');await db.prepare('CREATE TABLE monitor_state(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)').run();
 assert.equal((await call('/')).headers.get('location'),'/auth/login');
 assert.equal((await call('/api/dashboard','',undefined,{'oai-authenticated-user-email':owner,'x-workbench-id':'fake'})).status,401);
 assert.equal((await call('/auth/setup','',{email:owner,password,secret:'wrong'})).status,403);
 assert.equal((await call('/auth/setup','',{email:owner,password,secret})).status,303);
 assert.equal((await call('/auth/setup','',{email:owner,password,secret})).status,403);
 const a=await login(owner);
 assert.equal((await call('/auth/accounts',a)).status,200);
 assert.equal((await call('/settings/access-log')).status,303);
 assert.equal((await call('/?sample=1')).status,303);
 assert.equal((await call('/auth/create',a,{email:staff,password},{origin:'https://other.invalid'})).status,403);
 assert.equal((await call('/auth/create',a,{email:staff,password})).status,303);
 const s=await login(staff);
 assert.equal((await call('/auth/accounts',s)).status,403);
 assert.equal((await call('/auth/reset',s,{email:owner,password})).status,403);
 for(const c of [a,s]){const r=await call('/',c);assert.equal(r.status,200);const html=await r.text();assert(html.includes(c===a?owner:staff));}
 const next=randomUUID();
 await call('/auth/reset',a,{email:staff,password:next});
 assert.equal((await call('/api/dashboard',s)).status,401);
 assert.equal((await call('/auth/login','',{email:staff,password})).headers.get('set-cookie'),null);
 const s2=await login(staff,next);
 await call('/auth/disable',a,{email:staff});
 assert.equal((await call('/api/dashboard',s2)).status,401);
 assert.equal((await call('/auth/login','',{email:staff,password:next})).headers.get('set-cookie'),null);
 await call('/auth/logout',a,{});
 assert.equal((await call('/api/dashboard',a)).status,401);
 console.log('Independent login tests passed');
}finally{await mf.dispose()}
