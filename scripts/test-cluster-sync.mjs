// Run after npm run build. All outbound requests are handled by the mock below.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {Miniflare,Response} from './worker-test-runtime.mjs';
import {refreshClusters} from '../lib/cluster-refresh.ts';
import {parseDaily,parseCpc,addMetrics,ratios} from '../lib/ads-model.ts';
import {clusterLabel,importCluster} from '../lib/cluster-label.ts';

const clusterNames=['Уфа','Оренбург','Уфа и Оренбург'];
assert.deepEqual(clusterNames.map(clusterLabel),['乌法','奥伦堡','乌法和奥伦堡']);
assert.equal(importCluster('乌法和奥伦堡',clusterNames),'Уфа и Оренбург');

const daily=parseDaily({rows:[{id:1,date:'2026-01-01',clicks:'20',toCart:'4'}]});
const products=parseCpc({1:{report:{rows:[{sku:1,clicks:80,addToCart:6}]}}},['1']);
const metrics=addMetrics([...daily,...products]);
assert.equal(metrics.carts,10);
assert.equal(ratios(metrics).cartRate,10);
assert.equal(ratios({...metrics,carts:0}).cartRate,0);
assert.equal(ratios({...metrics,clicks:0}).cartRate,null);
assert.equal(ratios(addMetrics([...daily,{...products[0],carts:undefined}])).cartRate,null);

const shops=['a','b','disabled','offline'].map(id=>({id,name:id,enabled:id!=='disabled',keyConfigured:id!=='offline'}));
const calls=[];
const errors=await refreshClusters(shops,async(id,part)=>{
  calls.push([id,part]);
  if(id==='a'&&part==='stock')throw Error('fixture failure');
  if(id==='a'&&part==='comparison')return {cooldown:true};
  return {cached:true};
},()=>{});
assert.deepEqual(calls,[['a','recent'],['b','recent'],['a','stock'],['b','stock'],['a','comparison'],['b','comparison']]);
assert.equal(errors.length,2);

const owner='owner@example.invalid',secret=randomUUID(),password=randomUUID();
const origin='https://test.invalid';
const files=readdirSync('dist/server',{recursive:true}).filter(x=>x.endsWith('.js')&&x!=='index.js');
const modules=['index.js',...files].map(x=>({type:'ESModule',path:'dist/server/'+x.replaceAll('\\','/')}));
const requested=[];
let incomplete=false,emptySales=false;
const mf=new Miniflare({
  modules,compatibilityFlags:['nodejs_compat'],compatibilityDate:'2025-10-01',d1Databases:['DB'],
  bindings:{LEDGER_OWNER_EMAIL:owner,LOGIN_SETUP_SECRET:secret,STORE_KEY_V2:randomBytes(32).toString('hex'),SYNC_VERIFY_KEY:randomBytes(32).toString('hex')},
  async outboundService(request){
    const path=new URL(request.url).pathname;
    requested.push(path);
    const body=await request.json();
    if(path==='/v3/product/list')return Response.json({result:{items:[{product_id:1}]}});
    if(path==='/v3/product/info/list')return Response.json({items:[{sku:42,offer_id:'toy',name:'Toy'}]});
    if(path==='/v1/analytics/stocks')return Response.json({items:[{sku:42,cluster_id:149,cluster_name:'Казань',warehouse_id:1,available_stock_count:1}]});
    assert.equal(path,'/v3/posting/fbo/list');
    if(emptySales)return Response.json({postings:[],has_next:false});
    if(incomplete)return Response.json({postings:[],has_next:true});
    const quantity=Date.now()-Date.parse(body.filter.since)<60*86400000?28:14;
    const order={posting_number:'one',status:'delivered',created_at:body.filter.since,
      products:[{offer_id:'toy',sku:42,quantity}],financial_data:{cluster_to:'149',cluster_from:'2'}};
    return Response.json({postings:[order,order,{...order,posting_number:'two',status:'cancelled'}],has_next:false});
  },
});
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
  const shop=new FormData();shop.set('expectedUpdatedAt','');
  for(const [key,val] of Object.entries({name:'a',op:'save',client_id:'123',api_key:randomUUID()}))shop.set(key,val);
  const form=new Request(origin,{method:'POST',body:shop});
  await json('/api/report?path=/admin/stores',new Uint8Array(await form.arrayBuffer()),{'Content-Type':form.headers.get('Content-Type')});
  const endpoint='/api/ledger-sync';
  const headers={'Content-Type':'application/json','X-Sync-Action':'ozon'};
  const request=(id,part)=>json(endpoint,JSON.stringify({id,kind:'stock',part}),headers);
  const before=await json('/api/dashboard');
  assert.equal(before.stores[0].salesAt,null);
  assert.deepEqual(await refreshClusters(before.stores,request,()=>{}),[]);
  const dashboard=await json('/api/dashboard');
  assert.deepEqual(dashboard.daily.map(r=>[r.period,r.quantity]),[['recent',28],['comparison',14]]);
  assert.equal(dashboard.rows.length,1);
  assert.equal(dashboard.rows[0].available,1);
  assert.equal(dashboard.rows[0].recentDaily,1);
  assert.ok(dashboard.rows[0].quantity>0);
  assert.equal(dashboard.aggregatedRows[0].recent,28);
  assert.equal((await request('a','recent')).cached,true);
  assert.equal(requested.filter(p=>p==='/v3/posting/fbo/list').length,2);
  const dailyPath=endpoint+'?daily=1';
  const dailyPost=JSON.stringify({id:'a',kind:'daily',part:'today'});
  assert.equal((await json(dailyPath)).shops[0].today,undefined);
  assert.equal((await json(dailyPath,dailyPost,headers)).ok,true);
  const daily=await json(dailyPath);
  assert.equal(daily.canSync,true);
  assert.deepEqual(daily.shops[0].rows.map(r=>[r.date,r.quantity]),[[daily.first,28],[daily.today,28]]);
  assert.equal((await json(dailyPath,dailyPost,headers)).cached,true);
  assert.equal((await json('/api/dashboard')).aggregatedRows[0].recent,28);
  incomplete=true;
  const liveKey='sales-live:a';
  const snapshot=JSON.parse((await db.prepare('SELECT value FROM monitor_state WHERE key=?').bind(liveKey).first()).value);
  snapshot.at='2000-01-01T00:00:00Z';
  await put(liveKey,JSON.stringify(snapshot));
  assert.equal((await call(dailyPath,dailyPost,headers)).status,400);
  assert.deepEqual((await json(dailyPath)).shops[0].rows,daily.shops[0].rows);
  incomplete=false;
  snapshot.window.start='2000-01-01T00:00:00Z';
  await put(liveKey,JSON.stringify(snapshot));
  const rolled=await json(dailyPath);
  assert.equal(rolled.shops[0].today,undefined);
  assert.equal(rolled.shops[0].rows.length,1);
  emptySales=true;
  await json(dailyPath,dailyPost,headers);
  const zero=await json(dailyPath);
  assert.ok(zero.shops[0].today);
  assert.equal(zero.shops[0].rows.length,1);
  emptySales=false;
  await assert.rejects(request('a','prices'),/参数无效/);
  assert.equal((await call(endpoint,'{}',{...headers,origin:'https://other.invalid'})).status,403);
  const refresh=()=>json(endpoint,'{}',{'X-Sync-Action':'refresh'});
  const ticket=await refresh();
  assert.ok(ticket.pending&&!ticket.delayed);
  assert.equal((await refresh()).pending,ticket.pending);
  const old=new Date(Date.now()-3600000).toISOString();
  await put('python:manual-sync',old);
  assert.deepEqual(await json(endpoint),{pending:old,delayed:true,configured:true});
  assert.equal((await refresh()).pending,old);
  await db.prepare("DELETE FROM monitor_state WHERE key='python:manual-sync'").run();
  assert.equal((await json(endpoint)).pending,null);
  // The ledger's calendar may end yesterday and even belong to a previous year.
  const fxDay=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const oldDay='2020-12-31';
  meta['/fx']={calendar:{[oldDay]:'W1205'},rates:{[oldDay]:11.1},today:oldDay,end:oldDay,history:[]};
  await put('ledger:v1:test:meta',gzipSync(JSON.stringify(meta)).toString('base64'));
  const fxPath='/api/report?path=%2Ffx',apply=fxPath+'%2Fapply';
  const initial=await json(fxPath);
  assert.equal(initial.today,fxDay);
  assert.ok(initial.canEdit&&Object.hasOwn(initial.calendar,fxDay));
  const entry=(rate,day=fxDay,revision=initial.revision)=>new URLSearchParams({day,rate,revision});
  for(const bad of ['0','-1','12.123456789','NaN','']){
    assert.equal((await call(apply,entry(bad))).status,400);
  }
  assert.equal((await call(apply,entry('12','2026-02-29'))).status,400);
  assert.equal((await call(apply,entry('12','2099-01-01'))).status,400);
  assert.equal((await call(apply,entry('12'),{origin:'https://other.invalid'})).status,403);
  assert.equal((await call(fxPath,entry('12'))).status,403);
  const formRate=new FormData();
  for(const [key,val] of entry('12.12345678'))formRate.set(key,val);
  const requestRate=new Request(origin,{method:'POST',body:formRate});
  await json(apply,new Uint8Array(await requestRate.arrayBuffer()),{'Content-Type':requestRate.headers.get('Content-Type')});
  const saved=await json(fxPath);
  assert.equal(saved.rates[fxDay],12.12345678);
  assert.equal((await call(apply,entry('13'))).status,409);
  await json(apply,entry('12.5',fxDay,saved.revision));
  await put('ledger:v1:next:meta',gzipSync(JSON.stringify(meta)).toString('base64'));
  await put('ledger:v1:active','next');
  const refreshed=await json(fxPath);
  assert.equal(refreshed.rates[fxDay],12.5);
  assert.equal(refreshed.rates[oldDay],11.1);
  assert.deepEqual(refreshed.history[0].slice(1),[fxDay,12.12345678,12.5]);
  const edits=[{day:oldDay,rate:'12',revision:refreshed.ledger},{day:'2020-12-30',rate:'11.87',revision:refreshed.ledger}];
  const batch=rows=>new URLSearchParams({ledger:refreshed.ledger,changes:JSON.stringify(rows)});
  assert.equal((await call(apply,batch([edits[0],edits[0]]))).status,400);
  assert.equal((await call(apply,batch([edits[0],{...edits[1],revision:'stale'}]))).status,409);
  assert.equal((await json(fxPath)).rates[oldDay],11.1);
  assert.equal((await json(apply,batch(edits))).count,2);
  const imported=await json(fxPath);
  assert.equal(imported.rates[oldDay],12);
  assert.equal(imported.rates['2020-12-30'],11.87);
  await json(apply,entry('12.3',oldDay,imported.revisions[oldDay]));
  assert.equal((await json(fxPath)).rates[oldDay],12.3);
  const staff='reader@example.invalid';
  assert.equal((await call('/auth/create',new URLSearchParams({email:staff,password}))).status,303);
  const staffLogin=await call('/auth/login',new URLSearchParams({email:staff,password}));
  cookie=staffLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await json(dailyPath)).canSync,false);
  assert.equal((await call(dailyPath,dailyPost,headers)).status,403);
  assert.equal((await json(fxPath)).canEdit,false);
  assert.equal((await call(apply,entry('13',fxDay,refreshed.revision))).status,403);
  assert.equal((await json(fxPath)).rates[fxDay],12.5);
  console.log('Daily FX calendar, persistence, edits, stale writes and permissions passed');
  console.log('Cluster sales, ad metrics and ledger queue checks passed');
}finally{await mf.dispose()}
