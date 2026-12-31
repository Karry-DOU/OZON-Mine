// Run after npm run build. All outbound requests are handled by the mock below.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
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
const fboRequests=[],fbsRequests=[],fbsPages=[];
let financeResponse,returnResponse,malformedFinance=false;
let interceptCloud;
let cloud=false,broken=false,badPrice=false,withFees=false;
let incomplete=false,emptySales=false;
const mf=new Miniflare({
  modules,compatibilityFlags:['nodejs_compat'],compatibilityDate:'2025-10-01',d1Databases:['DB'],
  bindings:{LEDGER_OWNER_EMAIL:owner,LOGIN_SETUP_SECRET:secret,STORE_KEY_V2:randomBytes(32).toString('hex')},
  async outboundService(request){
    const path=new URL(request.url).pathname;
    requested.push(path);
    if(path==='/api/client/token')return Response.json({access_token:'mock',expires_in:1000});
    if(path==='/api/client/statistics/daily/json')return Response.json({rows:[{date:'2026-01-02',id:1,moneySpent:33,views:10,clicks:2}]});
    const body=await request.json();
    if(cloud){
      const stub=await interceptCloud?.(path);
      if(stub)return stub;
      if(path==='/v3/posting/fbo/list'){
        fboRequests.push(body);
        return Response.json({postings:[{posting_number:'cloud',status:'delivered',products:[{sku:42,offer_id:'toy',quantity:2,price:badPrice?'bad':null}],financial_data:{products:[{sku:'42',price:'123.4567'}]}}],has_next:false});
      }
      if(path==='/v4/posting/fbs/list'){
        fbsRequests.push(body);
        return Response.json(fbsPages.shift()??{postings:[],has_next:false});
      }
      if(path==='/v1/finance/accrual/by-day'){
        if(malformedFinance)return new Response('{"partial":"never-show"');
        if(financeResponse)return Response.json(financeResponse);
        const accrued={currency:'RUB',amount:'-5'};
        return Response.json({accruals:withFees?[1011,1012,1013].map(type_id=>({
          accrual_id:'mock-'+type_id,total_amount:accrued,non_item_fee:{type_id,accrued}})):[]});
      }
      if(path==='/v1/finance/accrual/types')return Response.json({accrual_types:[
        {id:1011,description:'Первый'},{id:1012,description:'Второй'},{id:1013,description:'второй'}]});
      if(path==='/v1/returns/list')return Response.json(returnResponse??(broken?{}:{has_next:false,returns:[{id:1,product:{sku:42,quantity:1},type:'ClientReturn',logistic:{return_date:'2026-01-02T12:00:00Z'}}]}));
    }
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
  const shop=new FormData();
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
  assert.deepEqual(await json(endpoint),{configured:true,pending:null,delayed:false});
  assert.equal((await call(endpoint,'{}',{'X-Sync-Action':'refresh'})).status,409);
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
  cloud=true;
  const cloudMeta={...meta,'/fx':{rates:{'2026-12-15':9,'2026-12-16':12}},versions:[28],filters:[['','','','',0]],'/period-rule':{latest:'2026-01-01'},'/workbench-context':{items:[],ver:28}};
  await put('ledger:v1:next:meta',gzipSync(JSON.stringify(cloudMeta)).toString('base64'));
  const submitCloud=(kind,start='2026-01-02',end=start)=>JSON.stringify({kind,start,end});
  const advance=ticket=>json(endpoint,JSON.stringify({ticket,kind:'advance'}),headers);
  const compare='/api/report?path=/compare&head=28&reportVersion=28&cloud=1&mode=week&start=2025-12-29&page=8';
  assert.equal((await call(endpoint,submitCloud('seller','2026-01-01','2026-02-01'),headers)).status,400);
  const stateValue=async key=>(await db.prepare('SELECT value FROM monitor_state WHERE key=?').bind(key).first())?.value;
  const postedDay=()=>stateValue('cloud-day:next:2026-01-02:seller:a');
  const posting=number=>({posting_number:number,status:'delivered',products:[{sku:43,quantity:2}],
    financial_data:{products:[{sku:'43',price:{amount:'12.3456',currency_code:'rub'}}]}});
  const syncFbs=async(...pages)=>{
    fbsRequests.length=0;
    fbsPages.splice(0,fbsPages.length,...pages);
    const {job}=await json(endpoint,submitCloud('seller'),headers);
    return (await advance(job.ticket)).job;
  };
  await test('FBS v4 follows top-level cursors, requests financial data and stops at has_next=false',async()=>{
    const result=await syncFbs(
      {postings:[posting('first')],has_next:true,cursor:'token-A'},
      {postings:[posting('last')],has_next:false,cursor:'unused'});
    assert.equal(result.failed,false,result.message);
    const filter={since:'2026-01-02T00:00:00+03:00',to:'2026-01-02T23:59:59.999+03:00'};
    assert.deepEqual(fboRequests.at(-1).filter,filter);
    assert.deepEqual(fbsRequests,['','token-A'].map(cursor=>({
      filter,
      limit:100,cursor,sort_dir:'asc',with:{financial_data:true},
    })));
    const {orderLines,prices}=JSON.parse(await postedDay());
    assert.deepEqual(orderLines.map(r=>[r[5],r[8]]),[['cloud',246.91],['first',24.69],['last',24.69]]);
    assert.deepEqual(prices,['123.4567','12.3456','12.3456']);
  });
  const first={postings:[posting('first')],has_next:true,cursor:'token-A'};
  for(const [reason,pages,message] of [
    ['repeated cursor',[first,{postings:[posting('second')],has_next:true,cursor:'token-A'}],/订单分页不完整/],
    ['repeated posting_number',[first,{postings:[posting('first')],has_next:false}],/订单分页重复/],
    ['missing cursor',[{postings:[posting('first')],has_next:true}],/订单分页不完整/],
    ['empty intermediate page',[{postings:[],has_next:true,cursor:'token-B'}],/订单分页不完整/],
    ['missing has_next',[{postings:[]}],/订单响应异常/],
    ['legacy envelope',[{result:{postings:[],has_next:false}}],/订单响应异常/],
  ]){
    await test('FBS v4 rejects '+reason+' without replacing a published day',async()=>{
      const previous=await postedDay();
      const result=await syncFbs(...pages);
      assert.equal(result.failed,true);
      assert.match(result.message,message);
      assert.equal(fbsRequests.length,pages.length);
      assert.equal(await postedDay(),previous);
    });
  }
  await test('cloud day archives missing timestamps and conflicting versions without counting them',async()=>{
    const valid={id:1,product:{sku:42,quantity:1},type:'ClientReturn',logistic:{return_date:'2026-01-02T12:00:00Z'}};
    returnResponse={has_next:false,returns:[valid,{...valid,id:2,logistic:{}},
      {...valid,id:3},{...valid,id:3,product:{sku:42,quantity:2}}]};
    const sku={sku:43,quantity:1,price:{amount:'27218',currency:'RUB'}};
    const result=await syncFbs({postings:[{...posting('box'),products:[sku]}],has_next:false});
    returnResponse=undefined;
    assert.equal(result.failed,false,result.message);
    assert.match(result.message,/3 条退货记录待核实/);
    const day=JSON.parse(await postedDay());
    assert.equal(day.prices[1],'27218');
    assert.equal(day.orderLines[1][8],27218);
    assert.equal(day.returns.length,1);
    assert.deepEqual(day.returnReviews.map(r=>[r.number,r.sku,r.quantity,r.review]),[
      ['2','42',1,'缺少物流退货时间'],['3','42',1,'同一业务明细返回多个版本'],['3','42',2,'同一业务明细返回多个版本']]);
    const report=(await json(compare)).periods[0];
    assert.equal(report.returned,1);
    assert.equal(report.returnReviews.length,3);
    assert.match(report.cloudNote,/3 条退货记录待核实/);
  });
  await test('bad accrual amount preserves the previous day and reports the complete field and ID',async()=>{
    const previous=await postedDay();
    const id='op-'+'7'.repeat(112);
    const service={accrued:{amount:'bad-money',currency:'rub'}};
    financeResponse={accruals:[{accrual_id:id,total_amount:{currency:'RUB',amount:'10'},
      posting:{products:[{sku:43,delivery:{services:[service]}}]}}]};
    const result=await syncFbs();
    financeResponse=undefined;
    assert.equal(result.failed,true);
    for(const part of ['/v1/finance/accrual/by-day','accrual_id='+id,'posting.products[0].delivery.services[0].accrued.amount','bad-money'])
      assert.ok(result.message.includes(part));
    assert.equal(await postedDay(),previous);
  });
  await test('invalid upstream JSON identifies the endpoint without quoting the payload',async()=>{
    const previous=await postedDay();
    malformedFinance=true;
    const result=await syncFbs();
    malformedFinance=false;
    assert.equal(result.failed,true);
    assert.ok(result.message.includes('/v1/finance/accrual/by-day'));
    assert.match(result.message,/JSON/);
    assert.doesNotMatch(result.message,/never-show|partial/);
    assert.equal(await postedDay(),previous);
  });
  await test('invalid FBS object amount identifies the posting and keeps the published day',async()=>{
    const previous=await postedDay(),number='order-'+'8'.repeat(112);
    const p=posting(number);
    p.products[0].price={amount:'',currency:'RUB',extra:'never-show'};
    const result=await syncFbs({postings:[p],has_next:false});
    assert.equal(result.failed,true);
    for(const part of ['/v4/posting/fbs/list',number,'sku','rawPrice'])assert.ok(result.message.includes(part));
    assert.doesNotMatch(result.message,/never-show/);
    assert.equal(await postedDay(),previous);
  });
  fbsRequests.length=0;
  const {job}=await json(endpoint,submitCloud('seller'),headers);
  assert.equal(job.running,true);
  assert.equal((await call(endpoint,submitCloud('seller'),headers)).status,409);
  assert.equal((await advance('stale')).job.percent,0);
  const done=(await advance(job.ticket)).job;
  assert.equal(done.failed,false,done.message);
  assert.equal(done.percent,100);
  await test('FBS v4 empty final page leaves only FBO sales',async()=>{
    assert.deepEqual(fbsRequests.map(r=>r.cursor),['']);
    const {orderLines,prices}=JSON.parse(await postedDay());
    assert.deepEqual(orderLines.map(r=>r[5]),['cloud']);
    assert.deepEqual(prices,['123.4567']);
  });
  const period=(await json(compare)).periods[0];
  assert.equal(period.sales,246.91);
  assert.equal(period.customerRate,0.5);
  assert.equal(period.profit,null);
  badPrice=true;
  const invalid=(await json(endpoint,submitCloud('seller'),headers)).job;
  const failure=(await advance(invalid.ticket)).job;
  assert.equal(failure.failed,true);
  for(const field of ['posting_number','sku','rawPriceType','rawPrice','offer_id', '/v3/posting/fbo/list'])assert.ok(failure.message.includes(field));
  assert.deepEqual((await json(compare)).periods[0],period);
  assert.equal((await db.prepare("select value from monitor_state where key='ledger:v1:active'").first()).value,'next');
  badPrice=false;
  const retry=(await json(endpoint,submitCloud('seller','2026-01-01','2026-01-02'),headers)).job;
  assert.equal((await advance(retry.ticket)).job.percent,50);
  assert.deepEqual((await json(compare)).periods[0],period);
  broken=true;
  const failedReturns=(await advance(retry.ticket)).job;
  assert.equal(failedReturns.failed,true);
  assert.ok(failedReturns.message.includes('/v1/returns/list'));
  assert.deepEqual((await json(compare)).periods[0],period);
  assert.equal((await db.prepare("select count(*) as n from monitor_state where key like 'cloud-stage:%'").first()).n,0);
  console.log('Cloud ledger: resume, CAS, coverage, return ratios and failed batch isolation passed');
  shop.set('op','perf-save');
  const adsForm=new Request(origin,{method:'POST',body:shop});
  await json('/api/report?path=/admin/stores',new Uint8Array(await adsForm.arrayBuffer()),{'Content-Type':adsForm.headers.get('Content-Type')});
  const adJob=(await json(endpoint,submitCloud('ads'),headers)).job;
  const adDone=(await advance(adJob.ticket)).job;
  assert.equal(adDone.failed,false,adDone.message);
  const ad=(await json(compare.replace('page=8','page=5'))).periods[0].ad;
  assert.equal(ad.a,33);
  assert.equal(ad.ctr,0.2);
  assert.deepEqual((await json(compare)).periods[0],period);
  const adjustments='/api/lite-ledger?start=2026-01-02&end=2026-01-02';
  const writeLite=(rows,revision,digest)=>JSON.stringify({rows,revision,action:digest?'apply':'preview',digest});
  const raw=await json(adjustments);
  assert.equal(raw.facts.length,4);
  const unit=raw.facts.find(f=>f.cells[4]==='订单单价');
  assert.equal(unit.cells[6],123.4567);
  const product={tab:'产品参数',line:9,cells:['a','42','2026-01-01','toy','玩具','一级','二级',null,12,0,2,null,null,null,null]};
  assert.ok(raw.stores.some(s=>s.id==='a'&&s.bound));
  const namedProduct={...product,storeName:' A ',cells:[null,...product.cells.slice(1)]};
  const byName=await json(adjustments,writeLite([namedProduct],raw.revision),headers);
  assert.equal(byName.changes[0].after.cells[0],'a');
  const unmatchedShop={...namedProduct,storeName:'unbound'};
  assert.equal((await call(adjustments,writeLite([namedProduct,unmatchedShop],raw.revision),headers)).status,409);
  assert.equal((await json(adjustments)).master.length,0);
  const change=(f,value)=>({tab:'数据修正',line:9,cells:[...f.cells.slice(0,8),value==null?'恢复':'修正',value,'测试原因']});
  const patch=[product,change(unit,0),change(raw.facts.find(f=>f.cells[4]==='广告花费'),3)];
  const preview=await json(adjustments,writeLite(patch,raw.revision),headers);
  assert.equal(preview.after.costCny,28);
  assert.equal(preview.after.sales,0);
  assert.equal((await json(compare)).periods[0].sales,246.91);
  const commit=writeLite(patch,raw.revision,preview.digest);
  assert.equal((await call(adjustments,commit,{...headers,origin:'https://other.invalid'})).status,403);
  assert.equal((await json(adjustments,commit,headers)).count,3);
  assert.equal((await call(adjustments,commit,headers)).status,409);
  assert.equal((await json(compare)).periods[0].sales,0);
  assert.equal((await json(compare.replace('page=8','page=5'))).periods[0].ad.a,3);
  const changed=await json(adjustments);
  assert.equal(changed.history.length,3);
  assert.equal(changed.master.length,1);
  assert.equal(changed.facts.find(f=>f.key===unit.key).cells[6],123.4567);
  const restore=[change(changed.facts.find(f=>f.key===unit.key),null)];
  const restorePlan=await json(adjustments,writeLite(restore,changed.revision),headers);
  broken=false;
  const again=await json(endpoint,submitCloud('seller'),headers);
  assert.equal((await advance(again.job.ticket)).job.failed,false);
  assert.equal((await json(compare)).periods[0].sales,0);
  assert.equal((await call(adjustments,writeLite(restore,changed.revision,restorePlan.digest),headers)).status,409);
  const fresh=await json(adjustments,writeLite(restore,changed.revision),headers);
  await json(adjustments,writeLite(restore,changed.revision,fresh.digest),headers);
  assert.equal((await json(compare)).periods[0].sales,246.91);
  await put('ledger:v1:third:meta',gzipSync(JSON.stringify(cloudMeta)).toString('base64'));
  await put('ledger:v1:active','third');
  assert.equal((await json(compare)).periods[0].sales,246.91);
  assert.equal((await json(adjustments)).history.length,4);
  await put('ledger:v1:active','next');
  console.log('Lite master: preview, zero override, atomic edits, resync, restoration and ledger rotation passed');
  withFees=true;
  const testFees=await json(endpoint,submitCloud('seller','2026-01-01','2026-01-02'),headers);
  await advance(testFees.job.ticket);
  assert.equal((await advance(testFees.job.ticket)).job.failed,false);
  assert.equal(requested.filter(p=>p==='/v1/finance/accrual/types').length,1);
  const source=await json(adjustments);
  assert.equal(source.totals.unmatched,3);
  const rules=[
    {tab:'费用映射',line:9,cells:['1011','按代码','平台费用','确定','按流水',null,null]},
    {tab:'费用映射',line:10,cells:[null,'按名称','其他','原表-平摊',null,null,'Второй']},
    {tab:'费用映射',line:11,cells:[null,'名称候选','其他','另项','店铺',null,'Первый']}
  ];
  const feePreview=await json(adjustments,writeLite(rules,source.revision),headers);
  assert.equal(feePreview.after.unmatched,1);
  await json(adjustments,writeLite(rules,source.revision,feePreview.digest),headers);
  const matched=await json(adjustments);
  assert.equal(matched.totals.fees,-15);
  assert.deepEqual(matched.facts.filter(f=>f.via).map(f=>[f.via,f.originalName]),[
    ['费用代码','Первый'],['俄文原名','Второй'],['未匹配','второй']]);
  assert.equal(matched.master.filter(f=>f.tab==='费用映射').length,3);
  console.log('Fee rule import, dictionary reuse, exact matches, pending review and D1 persistence passed');
  // The fee sync covered two days of this week. Compare both days before
  // and after replacement, not just the single day in the edit window.
  const weekBefore=(await json(compare)).periods[0].sales;
  assert.equal(weekBefore,493.82);
  const full=(rows,revision,digest)=>JSON.stringify({...JSON.parse(writeLite(rows,revision,digest)),replace:true});
  const workbook=[namedProduct,...rules.slice(0,2)];
  const activate=await json(adjustments,full(workbook,matched.revision),headers);
  assert.equal(activate.retired.length,1);
  assert.equal(activate.changes.length,0);
  assert.equal((await json(adjustments)).standalone,false);
  const switchBody=full(workbook,matched.revision,activate.digest);
  assert.equal((await call(adjustments,full([...workbook,rules[2]],matched.revision,activate.digest),headers)).status,409);
  assert.equal((await call(adjustments,switchBody,{...headers,origin:'https://other.invalid'})).status,403);
  const currentJob=await stateValue('cloud-report:job');
  await put('cloud-report:job',JSON.stringify({running:true}));
  assert.equal((await call(adjustments,switchBody,headers)).status,409);
  assert.equal(await stateValue('ledger:v1:active'),'next');
  assert.equal((await json(adjustments)).master.length,4);
  await put('cloud-report:job',currentJob);
  await json(adjustments,switchBody,headers);
  assert.equal((await call(adjustments,switchBody,headers)).status,409);
  assert.equal(await stateValue('ledger:v1:active'),'lite');
  assert.equal(JSON.parse(await stateValue('lite:v1:source')).archive,'next');
  assert.ok(await stateValue('ledger:v1:next:meta'));
  assert.equal((await db.prepare("SELECT count(*) n FROM monitor_state WHERE key LIKE 'lite:v1:archive:%'").first()).n,1);
  const switched=await json(adjustments);
  assert.equal(switched.standalone,true);
  assert.deepEqual(switched.totals,matched.totals);
  assert.equal(switched.master.length,3);
  assert.deepEqual(switched.history,matched.history);
  assert.equal((await call(compare)).status,409);
  const context=await json('/api/report?path=/workbench-context');
  assert.equal(context.items[0].k,'42');
  const standaloneCompare=compare.replaceAll('=28','='+context.ver).replace('&cloud=1','');
  assert.equal((await json(standaloneCompare)).periods[0].sales,weekBefore);
  assert.equal((await json(standaloneCompare.replace('page=8','page=5'))).periods[0].ad.a,3);
  assert.equal((await call('/api/report?path=/ledger/export')).status,410);
  assert.equal((await call(standaloneCompare.replace('page=8','page=10'))).status,410);
  const resync=await json(endpoint,submitCloud('seller','2026-01-02','2026-01-02'),headers);
  assert.equal((await advance(resync.job.ticket)).job.failed,false);
  assert.equal((await json(standaloneCompare)).periods[0].sales,weekBefore);
  console.log('Full replacement, archived rules, retained corrections and independent cloud readback passed');
  await test('page=0: compare signed fees and verified settlements in December across scopes and old partitions',async()=>{
    const money=amount=>({amount:String(amount),currency:'rub'});
    const fee=(type_id,amount)=>({type_id,accrued:money(amount)});
    const entry=(accrual_id,value,parts)=>({accrual_id,total_amount:money(value),...parts});
    const posting=(amount,commission,quantity,delivery)=>({posting:{products:[{sku:42,quantity,
      commission:{sale_amount:money(amount),commission:money(commission),sale_commission:null},
      delivery:{total_accrued:money(delivery),services:[]}}]}});
    financeResponse={accruals:[
      entry('s',840,posting(1000,-100,2,-60)),entry('r',-180,posting(-200,20,1,0)),
      entry('stock',-12.34,{item_fees:{fees:[{sku:42,fees:[fee(46,-12.34)]}]}}),
      entry('promo',-20,{non_item_fee:fee(41,-20)}),entry('credit',4,{non_item_fee:fee(10,4)}),
      entry('box',-10,{container_fees:{fees:[fee(1011,-10)]}}),
      entry('unknown',-3,{non_item_fee:fee(1,-2)})]};
    const synced=await syncFbs();
    financeResponse=undefined;
    assert.equal(synced.failed,false,synced.message);
    const block=JSON.parse(await postedDay());
    assert.equal(block.finance.at(-1)[5],'未拆分流水 · 待核实');
    // Shift only the mock partition, independent of the CI machine's current day.
    const date='2026-12-15',key='cloud-day:next:'+date+':seller:';
    block.day=date;block.returns=[];
    for(const line of [...block.orderLines,...block.finance])line[0]=date;
    await put(key+'a',JSON.stringify(block));
    await put(key+'b',JSON.stringify({...block,storeId:'b',shop:'b',orderLines:[],prices:[],
      finance:[[date,'b','42','Toy','','销售入账',17,17,'AO','legacy']],settledUnits:undefined}));
    await put('workbench:fx:daily:'+date,JSON.stringify({day:date,rate:10,revision:'offline',history:[]}));
    const url=standaloneCompare.replace('page=8','page=0').replace('mode=week','mode=month').replace('2025-12-29','2026-12-01');
    const read=async (suffix='')=>(await json(url+suffix)).periods[0];
    const p=await read('&shop=a');
    assert.equal(p.rev,800);
    assert.deepEqual(p.expenses,{lines:[['待分类 · 销售佣金',80],['待分类 · 配送服务合计',60],
      ['待分类 · 点击广告',20],['待分类 · 仓储费',12.34],['平台费用',10],['待分类 · 赔偿',-4]],
      positive:182.34,credit:-4,net:178.34});
    assert.equal(p.expenseRows.length,2);
    assert.deepEqual(p.expenseRows.find(r=>r[1]==='42'),['a','42','玩具',140,0,0,12.34,0,0,0,60,0,80,0,0,0]);
    assert.deepEqual(p.expenseRows.find(r=>r[1]==='').slice(3),[null,0,0,0,0,20,-4,0,0,10,0,0,0]);
    assert.equal(p.quoteThrough,date);assert.equal(p.quoteMean,10);
    assert.equal(p.profit,null);assert.match(p.cloudNote,/含 1 条未拆分流水待核实/);
    assert.match(p.problems[0][4],/total_amount/);
    const scoped=await read('&project='+encodeURIComponent('一级'));
    assert.equal(scoped.rev,800);assert.equal(scoped.expenses.net,152.34);
    assert.equal(scoped.profit,507.66);assert.equal(scoped.margin,507.66/800);
    assert.equal(scoped.skuRows.length,1);assert.equal(scoped.skuRows[0].length,10);
    assert.equal((await read()).rev,817);
    const legacy=await read('&shop=b');
    assert.equal(legacy.rev,17);assert.equal(legacy.profit,null);
    assert.match(legacy.cloudNote,/缺结算件数/);
    const absent=await read('&shop=absent');
    assert.equal(absent.rev,null);assert.equal(absent.expenses,null);
    assert.equal(await stateValue(key+'a'),JSON.stringify(block));
    await put('cloud-day:next:2026-12-16:seller:a',JSON.stringify({...block,day:'2026-12-16',orderLines:[],finance:[]}));
    const twoDays=await read('&shop=a');
    assert.equal(twoDays.quoteThrough,'2026-12-16');assert.equal(twoDays.quoteMean,11);
  });
  const jobKey='cloud-report:job',lockKey='lock:'+jobKey;
  const readRun=async()=>JSON.parse(await stateValue(jobKey));
  const cancel=ticket=>json(endpoint,JSON.stringify({ticket,kind:'cancel'}),headers);
  const staged=async ticket=>(await db.prepare('SELECT count(*) AS n FROM monitor_state WHERE key LIKE ?')
    .bind('cloud-stage:'+ticket+':%').first()).n;
  const startPair=async()=>{
    const {job}=await json(endpoint,submitCloud('seller','2026-01-01','2026-01-02'),headers);
    assert.equal((await advance(job.ticket)).job.percent,50);
    assert.equal(await staged(job.ticket),1);
    return job.ticket;
  };
  await test('two concurrent reads keep FBO before FBS, preserve prices and never exceed two requests',async()=>{
    let active=0,peak=0;
    const both=Promise.withResolvers();
    interceptCloud=async path=>{
      peak=Math.max(++active,peak);
      if(active===2)both.resolve();
      if(path.includes('/posting/')){
        const timeout=setTimeout(both.resolve,2000);
        await both.promise;clearTimeout(timeout);
        if(path.includes('fbo'))await new Promise(resolve=>setTimeout(resolve,30));
      }
      active--;
    };
    const result=await syncFbs({postings:[posting('parallel')],has_next:false});
    interceptCloud=undefined;
    assert.equal(result.failed,false,result.message);
    assert.equal(peak,2);
    const block=JSON.parse(await postedDay());
    assert.deepEqual(block.orderLines.map(r=>r[5]),['cloud','parallel']);
    assert.deepEqual(block.prices,['123.4567','12.3456']);
    assert.equal(block.returns.length,1);
  });
  await test('one slice survives 429 and gateway error, then publishes on the third attempt',async()=>{
    const ticket=await startPair(),before=await postedDay();
    const codes=[429,502];
    let requests=0;
    interceptCloud=async path=>{
      if(path!=='/v1/returns/list')return;
      requests++;
      const status=codes.shift();
      if(status)return new Response('',{status,headers:status===429?{'Retry-After':'2'}:{}});
    };
    for(const n of [1,2]){
      const {job}=await advance(ticket);
      assert.equal(job.running,true,job.message);
      assert.equal(job.retries,n);
      assert.match(job.message,new RegExp('第 '+n+' 次重试'));
      assert.equal((await readRun()).index,1);
      assert.equal(await staged(ticket),1);
      assert.equal(await postedDay(),before);
      if(n===1){
        assert.ok(job.retryAt>Date.now());
        assert.equal((await advance(ticket)).job.retries,1);
        assert.equal(requests,1);
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,job.retryAt-Date.now())+30));
      }
    }
    const done=(await advance(ticket)).job;
    interceptCloud=undefined;
    assert.equal(requests,3);
    assert.equal(done.failed,false,done.message);
    assert.equal(done.percent,100);
    assert.equal(done.retries,0);
    assert.equal(await staged(ticket),0);
    assert.notEqual(await postedDay(),before);
  });
  await test('one deterministic error wins over a concurrent timeout and the original endpoint survives',async()=>{
    const before=await postedDay();
    interceptCloud=async path=>{
      if(path==='/v3/posting/fbo/list')return new Response('',{status:408});
      if(path==='/v4/posting/fbs/list')return new Response('',{status:404});
    };
    const result=await syncFbs();
    interceptCloud=undefined;
    assert.equal(result.failed,true,result.message);
    assert.equal(result.retries,0);
    assert.match(result.message,/\/v4\/posting\/fbs\/list.*HTTP 404/);
    assert.equal(await postedDay(),before);
  });
  await test('a recovered slice resets retries before the next day',async()=>{
    const {job}=await json(endpoint,submitCloud('seller','2026-01-01','2026-01-02'),headers);
    interceptCloud=async path=>path==='/v3/posting/fbo/list'?new Response('',{status:408}):undefined;
    assert.equal((await advance(job.ticket)).job.retries,1);
    interceptCloud=undefined;
    const midway=(await advance(job.ticket)).job;
    assert.equal(midway.retries,0);
    assert.equal(midway.percent,50);
    assert.equal(await staged(job.ticket),1);
    assert.equal((await cancel(job.ticket)).job.running,false);
    assert.equal(await staged(job.ticket),0);
  });
  for(const [status,attempts] of [[503,3],[404,1],[403,1],[401,1]]){
    await test('HTTP '+status+' stops after '+attempts+' attempt(s) and discards only unpublished slices',async()=>{
      const ticket=await startPair(),before=await postedDay();
      let calls=0;
      interceptCloud=async path=>{
        if(path==='/v1/finance/accrual/by-day'){calls++;return new Response('',{status})}
      };
      for(let i=1;i<=attempts;i++){
        const {job}=await advance(ticket);
        assert.equal(job.failed,i===attempts,job.message);
        assert.equal(job.running,i<attempts);
        assert.equal(await staged(ticket),i===attempts?0:1);
        if(i===attempts){
          assert.ok(job.message.includes('/v1/finance/accrual/by-day'));
          assert.ok(job.message.includes('HTTP '+status));
        }
      }
      interceptCloud=undefined;
      assert.equal(calls,attempts);
      assert.equal(await postedDay(),before);
    });
  }
  await test('busy, stale cancel and a late Worker cannot revive a cancelled batch',async()=>{
    const ticket=await startPair(),before=await postedDay();
    const enter=Promise.withResolvers(),leave=Promise.withResolvers();
    interceptCloud=async path=>{if(path==='/v3/posting/fbo/list'){enter.resolve();await leave.promise}};
    const active=advance(ticket);
    try{
      await Promise.race([enter.promise,active.then(()=>{throw Error('Expected a blocked FBO read')})]);
      const lock=await stateValue(lockKey);
      assert.ok(Number(lock)>Date.now()&&Number(lock)<=Date.now()+90000);
      assert.equal((await advance(ticket)).busy,true);
      assert.equal((await cancel(ticket)).job.running,true);
      await put(jobKey,JSON.stringify({...await readRun(),at:Date.now()-91000}));
      assert.equal((await cancel('stale')).job.running,true);
      assert.equal(await stateValue(lockKey),lock);
      const stopped=(await cancel(ticket)).job;
      assert.equal(stopped.running,false);
      assert.match(stopped.message,/已取消/);
      assert.equal(await stateValue(lockKey),undefined);
      assert.equal(await staged(ticket),0);
    }finally{leave.resolve();interceptCloud=undefined;await active}
    assert.equal((await readRun()).running,false);
    assert.equal(await staged(ticket),0);
    assert.equal(await postedDay(),before);
  });
  await test('ledger clock authenticates machine requests and resumes without replacing manual batches',async()=>{
    const admin=(kind,config)=>json(endpoint,JSON.stringify({kind,config}),headers);
    const settings=()=>json(endpoint+'?ozon=1');
    const machine=(action,token,extra={})=>mf.dispatchFetch(origin+'/api/ledger-clock',{
      method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...extra},
      body:JSON.stringify({action})});
    const secretKey='cloud-report:clock-secret';
    const rotate=()=>admin('clock-secret-rotate');
    assert.equal((await machine('status','wrong')).status,403);
    assert.equal((await call(endpoint,JSON.stringify({kind:'clock-secret-rotate'}),{})).status,403);
    const first=await rotate();
    const {token}=await rotate();
    assert.ok(/^[0-9a-f]{64}$/.test(token));
    const hash=createHash('sha256').update(token).digest('hex');
    assert.ok(JSON.parse(await stateValue(secretKey))===hash);
    const view=await settings();
    assert.equal(view.clockConfigured,true);
    assert.deepEqual(view.clockConfig,{enabled:true,kind:'all',days:2});
    assert.ok(!JSON.stringify(view).includes(hash)&&!JSON.stringify(view).includes(token));
    for(const value of [undefined,'wrong',first.token])assert.equal((await machine('status',value)).status,403);
    for(const extra of [{origin},{cookie:'unrelated=1'},{'x-workbench-id':'1'},{'oai-authenticated-role':'test'},{'content-type':'text/plain'}])
      assert.equal((await machine('status',token,extra)).status,403);
    const run=async action=>{
      const r=await machine(action,token);
      assert.equal(r.status,200);
      const payload=await r.json();
      assert.doesNotMatch(JSON.stringify(payload),/ticket|client_id|tasks|failures/);
      return payload;
    };
    assert.equal((await run('status')).autoEnabled,true);
    const auto=await run('ensure');
    assert.equal(auto.started,true);
    assert.equal(auto.job.end,view.today);
    assert.equal(Date.parse(auto.job.end)-Date.parse(auto.job.start),86400000);
    await cancel((await readRun()).ticket);
    await admin('clock-config',{enabled:false,kind:'ads'});
    assert.deepEqual(await run('ensure'),{started:false,running:false,skipped:'disabled'});
    const manual=await startPair();
    const original=await readRun();
    assert.equal((await run('ensure')).started,false);
    assert.deepEqual(await readRun(),original);
    await put(jobKey,JSON.stringify({...original,retryAt:Date.now()+60000}));
    assert.ok((await run('tick')).waitMs>0);
    await put(jobKey,JSON.stringify(original));
    await put(lockKey,String(Date.now()+60000));
    assert.equal((await run('tick')).busy,true);
    await db.prepare('DELETE FROM monitor_state WHERE key=?').bind(lockKey).run();
    assert.ok((await readRun()).ticket===manual);
    const done=await run('tick');
    assert.equal(done.running,false);
    assert.equal(done.job.percent,100);
    assert.equal((await run('tick')).running,false);
    await admin('clock-secret-revoke');
    assert.equal(await stateValue(secretKey),undefined);
    assert.equal((await machine('status',token)).status,403);
    assert.equal((await settings()).clockConfigured,false);
  });
  const staff='reader@example.invalid';
  assert.equal((await call('/auth/create',new URLSearchParams({email:staff,password}))).status,303);
  const staffLogin=await call('/auth/login',new URLSearchParams({email:staff,password}));
  cookie=staffLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await call(endpoint,JSON.stringify({kind:'clock-secret-rotate'}),headers)).status,403);
  assert.equal((await call(adjustments)).status,403);
  assert.equal((await call(adjustments,commit,headers)).status,403);
  assert.equal((await call(endpoint,submitCloud('seller'),headers)).status,403);
  assert.equal((await json(dailyPath)).canSync,false);
  assert.equal((await call(dailyPath,dailyPost,headers)).status,403);
  assert.equal((await json(fxPath)).canEdit,false);
  assert.equal((await call(apply,entry('13',fxDay,refreshed.revision))).status,403);
  assert.equal((await json(fxPath)).rates[fxDay],12.5);
  console.log('Daily FX calendar, persistence, edits, stale writes and permissions passed');
  console.log('Cluster sales, ad metrics and ledger queue checks passed');
}finally{await mf.dispose()}
