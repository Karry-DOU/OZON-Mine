import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {randomUUID,randomBytes} from 'node:crypto';
import {readdirSync} from 'node:fs';
import {Miniflare} from './worker-test-runtime.mjs';
const owner='owner@example.invalid',password=randomUUID(),secret=randomUUID(),origin='https://test.invalid';
const files=readdirSync('dist/server',{recursive:true}).filter(x=>x.endsWith('.js')&&x!=='index.js');
const modules=['index.js',...files].map(x=>({type:'ESModule',path:'dist/server/'+x.replaceAll('\\','/')}));

const mf=new Miniflare({modules,compatibilityFlags:['nodejs_compat'],compatibilityDate:'2025-10-01',
  d1Databases:['DB'],bindings:{LEDGER_OWNER_EMAIL:owner,LOGIN_SETUP_SECRET:secret,STORE_KEY_V2:randomBytes(32).toString('hex')},
  outboundService(){throw Error('Unexpected outbound request')}});
let cookie='';
function call(path,body,headers={}){
  return mf.dispatchFetch(origin+path,{redirect:'manual',headers:{origin,cookie,...headers},
    ...(body?{method:'POST',body}:{})});
}
async function json(path,body,headers){
  const r=await call(path,body,headers);
  const data=await r.json();
  assert.ok(r.ok,JSON.stringify(data.error));
  return data;
}
try{
  const db=await mf.getD1Database('DB');
  await db.prepare('CREATE TABLE monitor_state(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)').run();
  await db.prepare('CREATE TABLE plan_status_control(store_id,client_id,plan_key,revision,manual,fallback,synced,snapshot)').run();
  const put=(key,value)=>db.prepare('INSERT OR REPLACE INTO monitor_state VALUES(?,?,?)').bind(key,value,new Date().toISOString()).run();
  const meta={shops:[{id:'a',name:'a',enabled:true}],'/admin/stores':{stores:[{name:'a',skus:1}]},clusters:{}};
  await put('ledger:v1:active','test');
  await put('ledger:v1:test:meta',gzipSync(JSON.stringify(meta)).toString('base64'));
  assert.equal((await call('/auth/setup',new URLSearchParams({email:owner,password,secret}))).status,303);
  const login=await call('/auth/login',new URLSearchParams({email:owner,password}));
  cookie=login.headers.get('set-cookie').split(';')[0];

  const headers={'Content-Type':'application/json'};
  const post=(path,value)=>call(path,JSON.stringify(value),headers);
  const settings='/api/settings',shops='/api/report?path=/admin/stores',costs='/api/sku-costs';
  await test('settings stale insert and update, refresh then save',async()=>{
    const first=await json(settings,JSON.stringify({days:7,expectedUpdatedAt:null}),headers);
    assert.ok(first.updatedAt);
    const stale=await post(settings,{days:14,expectedUpdatedAt:null});
    assert.equal(stale.status,409);
    assert.equal((await stale.json()).latest.days,7);
    const second=await json(settings,JSON.stringify({days:14,expectedUpdatedAt:first.updatedAt}),headers);
    assert.notEqual(first.updatedAt,second.updatedAt);
    assert.equal((await post(settings,{days:28,expectedUpdatedAt:first.updatedAt})).status,409);
    assert.equal((await post(settings,{days:28})).status,400);
    assert.equal((await json('/api/dashboard')).settingsUpdatedAt,second.updatedAt);
  });
  await test('stale credential form never leaks vault fields',async()=>{
    async function save(version){
      const form=new FormData();
      for(const [k,v] of Object.entries({name:'a',client_id:'123',api_key:randomUUID(),op:'save',expectedUpdatedAt:version}))form.set(k,v);
      const req=new Request(origin,{method:'POST',body:form});
      return call(shops,new Uint8Array(await req.arrayBuffer()),{'Content-Type':req.headers.get('content-type')});
    }
    const saved=await save('');
    assert.equal(saved.status,200);
    const version=(await saved.json()).stores[0].updatedAt;
    const stale=await save('');
    assert.equal(stale.status,409);
    const result=await stale.json();
    assert.equal(result.updatedAt,version);
    assert.doesNotMatch(JSON.stringify(result),/ciphertext|api_key|client_id|"iv"/);
    assert.equal((await save(version)).status,200);
  });
  const records=['one','two'].map(offer=>({offer,currency:'RUB',overrides:{purchase:50}}));
  await put('ozon-live:v1:a:prices',JSON.stringify({items:records.map(r=>({...r,price:100,promo:90}))}));
  const [store]=await json(costs);
  const key='price-cost:sites-a:',model='sheet-model:sites-a:one';
  const save=(versions,rows=records,action='costs')=>post(costs,{id:'a',clientId:store.clientId,records:rows,versions,action});
  const history=async()=>Number((await db.prepare("SELECT COUNT(*) n FROM monitor_state WHERE key LIKE 'cost-archive:%'").first()).n);
  await test('stale second SKU blocks both writes and archives',async()=>{
    assert.equal((await save({[key+'one']:null,[key+'two']:null})).status,200);
    const [snapshot]=await json(costs);
    await db.prepare('UPDATE monitor_state SET value=?,updated_at=? WHERE key=?')
      .bind(JSON.stringify({...records[1],overrides:{purchase:60}}),'2026-01-01T00:00:00.000Z',key+'two').run();
    const stale=await save(snapshot.versions,records.map(r=>({...r,overrides:{purchase:70}})));
    assert.equal(stale.status,409);
    const conflict=await stale.json();
    assert.equal(conflict.latest[0].offer,'two');
    assert.equal(conflict.latest[0].value.overrides.purchase,60);
    assert.equal(await history(),0);
    const [fresh]=await json(costs);
    assert.deepEqual(fresh.costs.map(r=>r.overrides.purchase),[50,60]);
    assert.equal((await save(fresh.versions)).status,200);
    assert.equal(await history(),2);
  });
  await test('sheet re-import preserves packing and rejects stale model',async()=>{
    const row=inputs=>[{offer:'one',inputs}];
    assert.equal((await save({[model]:null},row({packing:6}),'models')).status,200);
    const [snapshot]=await json(costs);
    assert.equal((await save(snapshot.versions,row({purchase:33}),'models')).status,200);
    assert.equal((await save(snapshot.versions,row({purchase:1}),'models')).status,409);
    assert.deepEqual((await json(costs))[0].models[0].inputs,{packing:6,purchase:33});
  });
}finally{await mf.dispose()}
