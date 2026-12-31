// Synthetic stock only. All HTTP goes to the local Worker and temporary D1.
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {Miniflare} from './worker-test-runtime.mjs';
import {windows,defaults} from '../lib/model.ts';
import {inboundKind,projectInventory} from '../lib/replenishment.ts';
import {mergeSupplyPlans} from '../lib/fbo-plans.ts';
import {reconcileInbound} from '../lib/inbound-deductions.ts';

const shop={id:'one',name:'示例店',enabled:true,client_id:'offline-one',timezone:'Europe/Moscow'};
const at=new Date().toISOString();
const makeOrder=(id,state,slot,quantity)=>({id,number:'batch-'+id,created:at,updated:at,state,slot,
  supplies:[{id,state,clusterId:'M',warehouse:'North',bundle:id}],
  items:{[id]:[{offer:'sample',sku:'42',quantity}]}});
const orders=[makeOrder('1','IN_TRANSIT_TO_STORAGE_WAREHOUSE','',7),
  makeOrder('2','DATA_FILLING','',3),makeOrder('3','READY_TO_SUPPLY','2027-01-04T10:00:00Z',2)];
const row={offer:'sample',sku:'42',cluster:'北区',clusterId:'N',name:'模拟商品',warehouse:'A',available:2,transit:12,requested:4};
const snapshot={at,items:[row]};
const raw=mergeSupplyPlans(shop,orders,[],new Map([['M','北区']]));
const project=plans=>projectInventory(2,2,defaults.rule,plans,true,'2027-01-01');

test('Count all active quantities without assigning an invented arrival date',()=>{
  const plans=[...raw,{...raw[0],eta:'2026-12-29',quantity:4,received:1},
    {...raw[1],eta:'2027-12-01',quantity:5},{...raw[1],eta:'2027-01-05',quantity:1},
    {...raw[0],ignored:true},{...raw[0],status:'cancelled'},{...raw[0],status:'received'},
    {...raw[0],sourceUnavailable:true}];
  const r=project(plans);
  assert.deepEqual([r.transitDeducted,r.requestedDeducted,r.plannedInbound,r.quantity,r.position],[12,9,21,47,23]);
  assert.equal(r.datedInbound,3);assert.equal(r.overdue,3);
  assert.equal(r.timeline.reduce((sum,d)=>sum+d.incoming,0),3);
  assert.equal(project([{...raw[0],quantity:100}]).quantity,0);
  assert.equal(project([{...raw[0],ignored:true}]).quantity,68);
  assert.equal(projectInventory(null,2,defaults.rule,plans,true).quantity,null);
});
test('Reconcile supply batches before ignoring, separately by cluster and kind',()=>{
  const stock={at,items:[row,{...row,warehouse:'B',transit:1,requested:2},{...row,cluster:'南区',clusterId:'S',transit:1,requested:0}]};
  const applied=reconcileInbound(shop,raw,stock,new Map(),[{key:raw[0].statusKey,ignored:true,revision:1}]);
  assert.deepEqual(applied.filter(p=>p.source==='stock').map(p=>[p.cluster,inboundKind(p),p.quantity]),
    [['北区','transit',4],['北区','requested',3],['南区','transit',1]]);
  assert.equal(project(applied).plannedInbound,13);
  assert.equal(project(applied.filter(p=>p.cluster==='北区')).plannedInbound,12);
  assert.equal(project(reconcileInbound(shop,raw,null,new Map(),[])).plannedInbound,12);
});

test('D1 persists independent deductions, rejects stale changes and exposes only read-only legacy totals',async()=>{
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
    for(const file of ['0002_sku_categories','0004_plan_status']){
      for(const sql of readFileSync('drizzle/'+file+'.sql','utf8').split('--> statement-breakpoint')){
        if(sql.trim())await db.prepare(sql.trim()).run();
      }
    }
    const seed=async(key,value)=>db.prepare('INSERT INTO monitor_state VALUES(?,?,?)')
      .bind(key,typeof value==='string'?value:JSON.stringify(value),at).run();
    await seed('ledger:v1:active','lite');
    await seed('lite:v1:rev',{id:'demo',at});
    await seed('lite:v1:source',{shops:[shop],directory:[{name:shop.name,inventory:true,operations:true}],archive:'old'});
    await seed('lite:v1:row:p:'+JSON.stringify([shop.id,'42','2026-01-01']),{tab:'产品参数',at,by:owner,
      cells:[shop.id,'42','2026-01-01','sample','模拟商品','示例',null,null,20,2,0,30,45,55,3]});
    await seed('lite:v1:row:f:'+JSON.stringify(['22',null]),{tab:'费用映射',at,by:owner,
      cells:['22','配送','物流费用','配送','按流水',null,'Доставка']});
    const packed=v=>gzipSync(JSON.stringify(v)).toString('base64');
    await seed('ledger:v1:old:meta',packed({generated:at,versions:[9],shops:[shop],'/period-rule':{latest:'2026-12-15'},'/preview-products':[]}));
    await seed('ledger:v1:old:9/week/0',packed({reportVersion:9,periods:[{start:'2026-12-07',end:'2026-12-13',orders:7,units:11,sales:101.5,orderLines:['private']}]}));
    await seed('inventory:one',snapshot);
    await seed('fbo-live:offline-one',{run:'mock',at,count:orders.length,schema:1});
    await seed('fbo-clusters:offline-one',{entries:[{id:'N',name:'北区',macro:'M'}],at:Date.now()});
    for(const o of orders)await seed('fbo-orders:offline-one:mock:'+o.id,o);
    const range=windows(defaults).recent;
    await seed('sales:one:'+range.start+':'+range.end,{at,window:range,clientId:shop.client_id,
      items:[{...row,direction:'to',date:range.start.slice(0,10),quantity:56}]});
    const origin='https://test.invalid',path='/api/plans/status';
    let cookie='';
    const call=(url,body)=>mf.dispatchFetch(origin+url,{redirect:'manual',headers:{origin,cookie},...(body?{method:'POST',body}:{})});
    assert.notEqual((await call(path)).status,200);
    assert.equal((await call('/auth/setup',new URLSearchParams({email:owner,password,secret}))).status,303);
    const login=await call('/auth/login',new URLSearchParams({email:owner,password}));
    cookie=login.headers.get('set-cookie').split(';')[0];
    const query=async url=>{
      const r=await call(url),text=await r.text();
      assert.equal(r.status,200,text.slice(0,165));return JSON.parse(text);
    };
    const toggle=(p,ignored,revision=p.deductionRevision)=>mf.dispatchFetch(origin+path,{
      method:'POST',headers:{cookie,origin,'content-type':'application/json'},
      body:JSON.stringify({storeId:p.storeId,clientId:p.statusStoreClientId,action:'deduction',id:p.statusKey??p.id,ignored,revision})});
    const read=()=>query('/api/dashboard');
    const data=await read();
    const first=data.plans.find(p=>p.fboOrderId==='1');
    assert.equal(data.rows[0].quantity,52);
    assert.equal(data.aggregatedRows[0].plannedInbound,16);
    assert.equal((await toggle(first,true)).status,200);
    assert.equal((await toggle(first,false)).status,409);
    const changed=await read();
    assert.equal(changed.rows[0].quantity,59);
    assert.equal(changed.aggregatedRows[0].quantity,59);
    for(const r of [changed.rows[0],changed.aggregatedRows[0]]){
      assert.deepEqual([r.transitPending,r.requestedPending,r.transitDeducted,r.requestedDeducted,r.plannedInbound],[12,4,5,4,9]);
    }
    const ignored=changed.plans.find(p=>p.fboOrderId==='1');
    assert.equal(ignored.ignored,true);assert.equal(ignored.status,'shipped');
    const residual=changed.plans.find(p=>p.source==='stock'&&p.inboundKind==='requested');
    assert.equal((await toggle(residual,true)).status,200);
    assert.equal((await read()).rows[0].quantity,60);
    assert.equal((await toggle(ignored,false)).status,200);
    assert.equal((await toggle(residual,false,1)).status,200);
    assert.equal((await read()).rows[0].quantity,52);
    const archived=await query('/api/ledger-sync?ozon=1&archive=1&version=9');
    assert.equal(archived.periods[0].orders,7);
    assert.ok(!JSON.stringify(archived).includes('private'));
    assert.deepEqual(requests,[]);
  }finally{await mf.dispose()}
});
