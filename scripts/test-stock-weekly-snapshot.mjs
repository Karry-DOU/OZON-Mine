// Synthetic stock only. All HTTP goes to the local Worker and temporary D1.
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {Miniflare} from './worker-test-runtime.mjs';
import {defaultZone,localDay} from '../lib/operating-day.ts';
import {freezeStockWeek,compareStock,shiftDate,monday,stockWeekPrefix} from '../lib/stock-weekly-snapshot.ts';

const a={id:'one',name:'示例甲'},b={id:'two',name:'示例乙'};
const item=(sku,available,transit=1,requested=2,clusterId='1')=>({
  sku,offer:'offer-'+sku,name:'测试商品',clusterId,cluster:'分区'+clusterId,warehouse:'W',available,transit,requested
});
const snap=(at,...items)=>({at,items});
const first='2027-01-03T21:00:00.123Z'; // Monday in Moscow, Sunday UTC
const catalog={stores:[],revision:1,categories:[{id:'toys',name:'玩具',count:1}],products:[
  {storeId:a.id,sku:'42',offer:'offer-42',name:'玩具',categoryId:'toys',master:{total:10.25}},
  {storeId:a.id,sku:'43',offer:'offer-43',name:'配件',categoryId:null,master:{total:3}}
]};
function memory(){
  const values=new Map();
  const save=async(key,value,previous)=>{
    assert.equal(previous,null);
    if(values.has(key))return false;
    values.set(key,value);return true;
  };
  return {values,save};
}
test('Moscow midnight freezes the preceding Monday through Sunday across the year boundary',async()=>{
  const {values,save}=memory();
  assert.equal(await freezeStockWeek(a,snap('2027-01-03T20:59:59.999Z',item('42',55)),save),false);
  const rows=[item('42',3),item('42',4,5,6,'2'),{...item('42',1),warehouse:'second'}];
  assert.ok(await freezeStockWeek(a,snap(first,...rows),save));
  const s=values.get('stock-weekly-snapshot:one:2026-12-28');
  assert.equal(s.capturedAt,first);assert.equal(s.timezone,'Europe/Moscow');assert.equal(s.source,'api-monday-earliest');
  assert.equal(s.weekEnd,'2027-01-03');assert.equal(s.weekStart,'2026-12-28');
  assert.equal(s.storeId,a.id);assert.equal(s.storeName,a.name);
  assert.deepEqual(s.items.map(r=>[r.sku,r.offer,r.available,r.transit,r.requested]),[['42','offer-42',8,7,10]]);
  assert.deepEqual(s.items[0].clusters.map(c=>c.available),[4,4]);
  assert.equal(await freezeStockWeek(a,snap('2027-01-04T20:59:59.999Z',item('42',99)),save),false);
  assert.equal(s.items[0].available,8);
});
test('No Tuesday to Sunday backfill, empty and invalid responses do not consume the slot',async()=>{
  const {save,values}=memory();
  for(let i=1;i<=6;i++){
    const at=shiftDate('2027-01-04',i)+'T12:00:00Z';
    assert.equal(await freezeStockWeek(a,snap(at,item('42',3)),save),false);
  }
  for(const raw of [snap(first),snap('invalid',item('42',4)),snap(first,item('',1)),snap(first,item('42',null))]){
    assert.equal(await freezeStockWeek(a,raw,save),false);
  }
  assert.equal(values.size,0);
  assert.ok(await freezeStockWeek(a,snap(first,item('42',0,0,0)),save));
});
test('SKU categories, valuation, consecutive deltas and explicit unknowns',async()=>{
  const {values,save}=memory();
  await freezeStockWeek(a,snap(first,item('42',4,1,1),item('43',1,0,0)),save);
  await freezeStockWeek(a,snap('2027-01-11T09:00:00Z',item('42',6,2,0),item('43',1,0,0)),save);
  const current=new Map([[a.id,snap('2027-01-12T08:00:00Z',item('42',0,0,0),item('44',5,0,1))]]);
  const input={stores:[a],today:'2027-01-12',history:[...values.values()],current,catalog,weeks:4};
  const {periods}=compareStock(input);
  const [prev,p,live]=periods;
  assert.equal(periods.length,3);assert.equal(prev.totalValue,64.5);
  assert.deepEqual([p.available,p.transit,p.requested,p.availableValue,p.transitValue,p.requestedValue,p.totalValue],[7,2,0,64.5,20.5,0,85]);
  assert.equal(p.delta.totalValue,20.5);assert.equal(p.delta.available,2);
  assert.equal(p.categories[1].name,'未分类');assert.equal(p.categories[0].share,82/85);
  assert.equal(p.categories[0].delta.available,2);assert.equal(p.categories[0].items[0].delta.totalValue,20.5);
  assert.equal(live.live,true);assert.equal(live.missingCostSkus,1);assert.equal(live.totalValue,null);
  assert.equal(live.available,5);assert.equal(live.delta.totalValue,null);
  assert.equal(live.categories[0].share,null);assert.equal(values.size,2);
  const scoped=compareStock({...input,categoryId:'toys'}).periods;
  assert.equal(scoped[1].totalValue,82);assert.equal(scoped[1].categories[0].share,82/85);
  assert.equal(scoped[2].totalValue,0);assert.equal(scoped[2].missingCostSkus,0);
  const blank=compareStock({...input,current:new Map([[a.id,snap(first,item('42',1,null,0))]])}).periods.at(-1);
  assert.equal(blank.transit,null);assert.equal(blank.totalValue,null);assert.equal(blank.incompleteItems,1);
  const gap=compareStock({...input,history:[input.history[0]]}).periods;
  assert.deepEqual(gap[1].missingStores,[a.name]);assert.equal(gap[2].delta.available,null);
  const costRows=['2026-12-01','2027-01-05'].map((when,i)=>({tab:'产品参数',cells:[a.id,'42',when,null,null,null,null,null,2+i,0,0]}));
  const dated=compareStock({...input,costRows,categoryId:'toys'}).periods;
  assert.deepEqual(dated.map(x=>x.totalValue),[12,24,0]);
});

test('Shared report engine still initializes sales, ads, returns and storage without the retired stock view',async()=>{
  const window={};
  runInNewContext(readFileSync('public/native-report.js','utf8'),{
    window,matchMedia:()=>({matches:true}),localStorage:{getItem:()=>null},setTimeout:()=>0
  });
  const requests=[];
  for(const page of [0,5,8,10,6]){
    const nodes={main:{isConnected:true,replaceChildren(){}},period:{},compare:{isConnected:true}};
    const root={getElementById:id=>nodes[id],addEventListener(){}};
    const report=window.createReportView(root,{},async path=>{
      requests.push(path);
      return {ok:false,json:async()=>({error:'offline fixture'})};
    });
    report.update(page,false,{},{});
    await new Promise(resolve=>setImmediate(resolve));
    if(page===6)assert.match(nodes.main.textContent,/库存已迁移/);
    else assert.equal(nodes.compare.textContent,'offline fixture');
  }
  assert.deepEqual(requests,Array(4).fill('/period-rule'));
});

test('Authenticated D1 read retains first writer, lists missing enabled shops, and handles a later retry',async()=>{
  const owner='operator@example.invalid',password=randomUUID(),secret=randomUUID();
  const files=readdirSync('dist/server',{recursive:true}).filter(x=>x.endsWith('.js')&&x!=='index.js');
  const modules=['index.js',...files].map(x=>({type:'ESModule',path:'dist/server/'+x.replaceAll('\\','/')}));
  const requests=[];
  const mf=new Miniflare({modules,compatibilityFlags:['nodejs_compat'],compatibilityDate:'2025-10-01',d1Databases:['DB'],
    bindings:{LEDGER_OWNER_EMAIL:owner,LOGIN_SETUP_SECRET:secret},
    async outboundService(request){requests.push(request.url);throw Error('No outbound traffic allowed')}});
  try{
    const db=await mf.getD1Database('DB');
    await db.prepare('CREATE TABLE monitor_state(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)').run();
    for(const sql of readFileSync('drizzle/0002_sku_categories.sql','utf8').split('--> statement-breakpoint')){
      if(sql.trim())await db.prepare(sql.trim()).run();
    }
    const stores=[a,b,{id:'disabled',name:'停用'}].map(s=>({...s,enabled:s.id!=='disabled'}));
    const meta={shops:stores,'/admin/stores':{stores:stores.map(s=>({name:s.name,skus:1}))},
      '/preview-products':[{shop:a.name,sku:'42',name:'示例商品',offer:'offer-42',total:2.5}],clusters:{}};
    const insert=async(key,value,previous)=>{
      assert.equal(previous,null);
      const result=await db.prepare('INSERT INTO monitor_state VALUES(?,?,?) ON CONFLICT(key) DO NOTHING')
        .bind(key,typeof value==='string'?value:JSON.stringify(value),new Date().toISOString()).run();
      return result.meta.changes===1;
    };
    await insert('ledger:v1:active','test',null);
    await insert('ledger:v1:test:meta',gzipSync(JSON.stringify(meta)).toString('base64'),null);
    await db.prepare("INSERT INTO sku_category VALUES('toy','玩具','玩具')").run();
    await db.prepare("INSERT INTO sku_category_product VALUES('one','offline-one','42','offer-42','示例商品','toy')").run();
    const origin='https://test.invalid',path='/api/stock-snapshots';
    let cookie='';
    const call=(url,body)=>mf.dispatchFetch(origin+url,{redirect:'manual',headers:{origin,cookie},...(body?{method:'POST',body}:{})});
    const read=async(query='')=>{
      const r=await call(path+query);assert.equal(r.status,200);return r.json();
    };
    assert.notEqual((await call(path)).status,200);
    assert.equal((await call('/auth/setup',new URLSearchParams({email:owner,password,secret}))).status,303);
    const login=await call('/auth/login',new URLSearchParams({email:owner,password}));
    cookie=login.headers.get('set-cookie').split(';')[0];
    const mark=monday(localDay(new Date(),defaultZone)),start=shiftDate(mark,-7);
    const early=mark+'T01:00:00.000Z',late=mark+'T12:00:00.000Z';
    await insert('inventory:'+a.id,snap(late,item('42',17)),null);
    const cold=await read();
    assert.equal(cold.periods.length,1);assert.equal(cold.periods[0].live,true);
    assert.deepEqual(cold.periods[0].missingStores,[b.name]);
    assert.equal((await read('?storeId=one')).periods[0].available,17);
    assert.equal((await call(path+'?storeId=disabled')).status,400);
    assert.equal((await call(path+'?weeks=5')).status,400);
    assert.equal((await call('/api/report?path=/inventory/view')).status,410);
    assert.equal((await call('/api/report?path=/compare&page=6')).status,410);
    assert.ok(await freezeStockWeek(a,snap(early,item('42',4)),insert));
    assert.equal(await freezeStockWeek(b,snap(early),insert),false);
    assert.equal(await freezeStockWeek(a,snap(late,item('42',99)),insert),false);
    const partial=await read('?weeks=8');
    assert.equal(partial.periods[0].weekStart,start);
    assert.deepEqual(partial.periods[0].missingStores,[b.name]);
    assert.equal(partial.periods[0].available,null);
    assert.equal(partial.periods[0].categories[0].items[0].available,4);
    assert.deepEqual((await read('?storeId=two')).periods[0].missingStores,[b.name]);
    assert.ok(await freezeStockWeek(b,snap(late,item('42',2)),insert));
    const complete=await read('?weeks=all');
    assert.deepEqual(complete.periods[0].missingStores,[]);
    assert.equal(complete.periods[0].available,6);
    assert.equal(complete.periods[0].missingCostSkus,1);
    assert.equal(complete.periods[0].totalValue,null);
    assert.deepEqual(complete.periods[0].categories.map(c=>c.name),['玩具','未分类']);
    const only=await read('?storeId=one&categoryId=toy');
    assert.equal(only.periods[0].totalValue,17.5);
    assert.equal(only.periods[1].delta.available,13);
    const stored=await db.prepare('SELECT key,value FROM monitor_state WHERE key LIKE ?').bind(stockWeekPrefix+'%').all();
    assert.equal(stored.results.length,2);
    assert.equal(JSON.parse(stored.results.find(r=>r.key===stockWeekPrefix+a.id+':'+start).value).capturedAt,early);
    assert.deepEqual(requests,[]);
  }finally{await mf.dispose()}
});
