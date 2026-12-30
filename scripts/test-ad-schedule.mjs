// Exercise the built Worker with a disposable ledger and mocked Performance API.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {Miniflare,Response} from './worker-test-runtime.mjs';

const owner='owner@example.invalid',staff='staff@example.invalid',secret=randomUUID(),password=randomUUID();
const origin='https://test.invalid',json={'Content-Type':'application/json'};
const files=readdirSync('dist/server',{recursive:true}).filter(x=>x.endsWith('.js')&&x!=='index.js');
const modules=['index.js',...files].map(x=>({type:'ESModule',path:'dist/server/'+x.replaceAll('\\','/')}));
const calls=[];
const mf=new Miniflare({
  modules,compatibilityFlags:['nodejs_compat'],compatibilityDate:'2025-10-01',d1Databases:['DB'],
  bindings:{LEDGER_OWNER_EMAIL:owner,LOGIN_SETUP_SECRET:secret,STORE_KEY_V2:randomBytes(32).toString('hex')},
  async outboundService(request){
    const path=new URL(request.url).pathname;
    calls.push(path);
    if(path==='/api/client/token')return Response.json({access_token:'mock',expires_in:1800});
    if(path==='/api/client/campaign')return Response.json({list:[{
      id:'42',title:'Test',advObjectType:'SKU',paymentType:'CPC',state:'CAMPAIGN_STATE_INACTIVE',
    }]});
    return Response.json({error:'Unexpected API call'},{status:500});
  },
});
function post(path,headers,body){
  return mf.dispatchFetch(origin+path,{method:'POST',redirect:'manual',headers,body});
}
async function ok(response){
  const data=await response.json();
  assert.ok(response.ok,JSON.stringify(data.error));
  return data;
}
async function login(email){
  const r=await post('/auth/login',{origin},new URLSearchParams({email,password}));
  assert.equal(r.status,303);
  return r.headers.get('set-cookie').split(';')[0];
}
try{
  const db=await mf.getD1Database('DB');
  await db.prepare('CREATE TABLE monitor_state(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)').run();
  await db.prepare(readFileSync('drizzle/0005_ad_clock_ticket.sql','utf8')).run();
  const put=(key,value)=>db.prepare('INSERT OR REPLACE INTO monitor_state VALUES(?,?,?)').bind(key,value,new Date().toISOString()).run();
  const meta={shops:[{id:'a',name:'a',enabled:true}],'/admin/stores':{stores:[{name:'a',skus:1}]},clusters:{}};
  await put('ledger:v1:active','test');
  await put('ledger:v1:test:meta',gzipSync(JSON.stringify(meta)).toString('base64'));
  assert.equal((await post('/auth/setup',{origin},new URLSearchParams({email:owner,password,secret}))).status,303);
  const cookie=await login(owner);
  assert.equal((await post('/auth/create',{origin,cookie},new URLSearchParams({email:staff,password}))).status,303);
  const schedule=(action,fields={},headers={})=>post('/api/ad-schedule',{origin,cookie,...json,...headers},JSON.stringify({store:'a',action,...fields}));
  const clock=(action,headers={},fields={})=>post('/api/ad-clock',{...json,...headers},JSON.stringify({action,...fields}));
  const view=await ok(await schedule('view'));
  assert.deepEqual(view.rules,[]);
  assert.equal(view.heartbeat,null);
  assert.equal((await schedule('view',{}, {cookie:''})).status,401);
  assert.equal((await schedule('view',{}, {cookie:await login(staff)})).status,403);
  assert.equal((await schedule('view',{}, {origin:'https://other.invalid'})).status,403);
  assert.equal((await schedule('view',{}, {'Content-Type':'text/plain'})).status,403);
  assert.equal((await post('/api/report?path=/update',{origin,cookie,...json},'{}')).status,403);

  let shopVersion='';
  for(const op of ['save','perf-save']){
    const form=new FormData();form.set('expectedUpdatedAt',shopVersion);
    for(const [key,value] of Object.entries({name:'a',op,client_id:'123',api_key:randomUUID()}))form.set(key,value);
    const request=new Request(origin,{method:'POST',body:form});
    const savedShop=await ok(await post('/api/report?path=/admin/stores',{origin,cookie,'Content-Type':request.headers.get('content-type')},new Uint8Array(await request.arrayBuffer())));
    shopVersion=savedShop.stores[0].updatedAt;
  }
  const options=await ok(await schedule('choices'));
  const saved=await ok(await schedule('save',{version:view.version,ids:['42'],zone:'Asia/Shanghai',
    slots:[{days:[1],start:9,end:20}],seller:options.seller,account:options.account}));
  assert.equal(saved.rules[0].enabled,false);
  const confirm={version:saved.version,id:saved.rules[0].id,confirm:true};
  const stale=await schedule('enable',confirm);
  assert.equal(stale.status,400);
  assert.match((await stale.json()).error,/云端检查/);

  await put('ad-clock-status',JSON.stringify({at:Date.now()-91*60000,due:0}));
  const delayed=await schedule('enable',confirm);
  assert.equal(delayed.status,400);
  assert.match((await delayed.json()).error,/云端检查/);
  const previous=(await ok(await schedule('view'))).heartbeat.at;
  assert.equal((await clock('check')).status,403);
  assert.equal((await post('/api/ad-clock?issue=1',{origin,cookie,...json},'{}')).status,403);
  assert.equal((await post('/api/ad-clock?issue=1',json,'{}')).status,204);
  const {ticket}=await db.prepare('SELECT ticket FROM ad_clock_ticket').first();
  const auth={Authorization:'Bearer '+ticket};
  assert.equal((await clock('check',{...auth,origin,cookie})).status,403);
  assert.equal((await clock('check',{...auth,'oai-authenticated-user-id':'test'})).status,403);
  assert.equal((await ok(await schedule('view'))).heartbeat.at,previous);
  const checked=await ok(await clock('check',{...auth,'Content-Type':'application/json; charset=UTF-8'}));
  assert.deepEqual(checked.ids,[]);
  assert.equal((await ok(await schedule('view'))).heartbeat.at,checked.last.at);
  assert.equal((await schedule('enable',{...confirm,confirm:false})).status,400);
  const enabled=await ok(await schedule('enable',confirm));
  assert.equal(enabled.rules[0].enabled,true);
  assert.ok(enabled.rules[0].startAt>Date.now());
  const paused=await ok(await schedule('pause',{version:enabled.version,id:confirm.id}));
  assert.equal(paused.rules[0].enabled,false);
  assert.deepEqual(await ok(await clock('tick',auth,{id:'a'})),{failed:0,changed:0,done:0});
  await db.prepare("UPDATE ad_clock_ticket SET expires='2000-01-01T00:00:00.000Z'").run();
  assert.equal((await clock('check',auth)).status,403);
  assert.ok(calls.every(path=>['/api/client/token','/api/client/campaign'].includes(path)));
  console.log('Ad schedule: permissions, ledger isolation, heartbeat, confirmed activation and pause passed');
}finally{await mf.dispose()}
