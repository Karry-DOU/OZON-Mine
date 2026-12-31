import type {Catalog,CatalogItem,StockItem,SalesSnapshot,SalesLine} from './inventory-types';
import { Store, readState, writeState, pruneState, removeState } from './server';
import { mergeSnapshot, moscowDay, shiftDay, DailySnapshot } from './replenishment';
import {localDay,defaultZone} from './operating-day';
import {sellerJson,recordPriceReuse} from './ozon-request-server';
export class OzonError extends Error {}
export async function ozon<T=import('./seller-types').SellerPage>(store: Store, path: string, body: unknown) {
  return sellerJson<T>(store,path,body,store.requestSource??'workbench');
}
export async function catalog(store: Store) {
  const cached = await readState<Catalog>('catalog:'+store.id);
  if (cached && (cached.clientId===undefined || cached.clientId===store.client_id) && Date.now()-cached.at<86400000) return cached.items;
  const products:{product_id:string|number}[]=[]; let cursor=''; const seen=new Set<string>();
  for(let page=0;page<100;page++) {
    const data = await ozon<import('./seller-types').ProductList>(store,'/v3/product/list',{filter:{visibility:'ALL'},limit:1000,last_id:cursor});
    const result=data.result; if(!result || !Array.isArray(result.items)) throw new OzonError('商品列表响应格式已变化');
    products.push(...result.items);
    if(result.items.length<1000 || !result.last_id) break;
    if(seen.has(result.last_id)) throw new OzonError('商品分页游标重复，已停止，未使用不完整数据');
    cursor=result.last_id;seen.add(cursor);
    if(page===99) throw new OzonError('商品超过安全分页上限，未使用不完整数据');
  }
  const items:CatalogItem[]=[];
  for(let i=0;i<products.length;i+=1000) {
    const data=await ozon(store,'/v3/product/info/list',{product_id:products.slice(i,i+1000).map(p=>String(p.product_id))});
    if(!Array.isArray(data.items)) throw new OzonError('商品详情响应格式已变化');
    for(const p of data.items) {
      const skus=new Set([p.sku,...(p.sources||[]).map((s:{sku:unknown})=>s.sku)].filter(Boolean).map(String));
      for(const sku of skus) items.push({sku,offer:String(p.offer_id||''),name:String(p.name||'')});
    }
  }
  await writeState('catalog:'+store.id,{clientId:store.client_id,at:Date.now(),items}); return items;
}
const num = (x:unknown):number|null => x===null || x===undefined || x==='' || !Number.isFinite(Number(x)) ? null : Number(x);
export async function inventory(store: Store) {
  const bySku=new Map<string,{sku:string;name:string;offer:string}>();
  for(const p of await catalog(store)){
    const sku=String(p.sku);
    if(!/^[1-9]\d*$/.test(sku)||!Number.isSafeInteger(Number(sku)))throw new OzonError('库存商品标识无效，请核对商品目录');
    const prior=bySku.get(sku);
    if(prior?.offer&&p.offer&&prior.offer!==p.offer)throw new OzonError('同一库存 SKU 对应多个货号，已保留上次库存');
    if(!prior?.offer)bySku.set(sku,{...p,sku});
  }
  const products=[...bySku.values()].sort((a,b)=>Number(a.sku)-Number(b.sku));
  const stage='inventory-progress:'+store.client_id;
  const signature=JSON.stringify(products.map(p=>[p.sku,p.offer]));
  const saved=products.length>100?await readState<{signature:string;started:number;offset:number;items:StockItem[]}>(stage):null;
  const resume=saved?.signature===signature&&saved.items.every(r=>r.sku)&&
    localDay(new Date(saved.started),defaultZone)===localDay(new Date(),defaultZone)&&Date.now()-saved.started<35*60000&&saved.offset<products.length;
  const started=resume?saved.started:Date.now(),items:StockItem[]=resume?saved.items:[];
  for(let i=resume?saved.offset:0;i<products.length;i+=100) {
    const response=await ozon<{items:import('./seller-types').StockInfo[]}>(store,'/v1/analytics/stocks',{skus:products.slice(i,i+100).map(p=>Number(p.sku))});
    if(!Array.isArray(response.items)) throw new OzonError('库存响应格式已变化，不能将缺失值当作零');
    for(const r of response.items) {
      const p=bySku.get(String(r.sku));
      if(!p)throw new OzonError('库存 SKU 与请求的商品不一致');
      const offer=String(r.offer_id||p?.offer||'');
      if(!offer) throw new OzonError('库存商品缺少货号映射，已停止同步');
      items.push({sku:p.sku,requested:num(r.requested_stock_count),offer,name:String(r.name||p?.name||''),clusterId:String(r.cluster_id??''),cluster:String(r.cluster_name||'未映射集群'),warehouse:String(r.warehouse_id??r.warehouse_name??''),available:num(r.available_stock_count),transit:num(r.transit_stock_count ?? r.inbound_replenishment)});
    }
    // Checkpoint successful batches only. Partial results never replace the live snapshot.
    if(i+100<products.length)await writeState(stage,{signature,started,offset:i+100,items});
  }
  const seen = new Set<string>();
  for(const r of items) { const key=JSON.stringify([r.sku,r.clusterId||r.cluster,r.warehouse]); if(seen.has(key)) throw new OzonError('库存存在重复仓库货号记录，需要核对映射'); seen.add(key); }
  if(products.length&&!items.some(r=>r.available!==null))throw new OzonError('库存响应为空，保留上次有效数据');
  const snapshot={at:new Date().toISOString(),items,productCount:new Set(products.map(p=>p.offer)).size};
  const date=moscowDay(new Date(snapshot.at)),prefix='snapshot:'+store.id+':';
  const previous=await readState<DailySnapshot>(prefix+date);
  await writeState(prefix+date,mergeSnapshot(previous,snapshot));
  await pruneState(prefix,shiftDay(date,-120));
  await writeState('inventory:'+store.id,snapshot);if(saved||products.length>100)await removeState(stage);return snapshot;
}
type SalesRange={start:string;end:string};
type CompleteSales=SalesSnapshot;
function reusableSales(s:CompleteSales|null,store:Store,age:number):s is CompleteSales {
  return !!s&&s.clientId===store.client_id&&Array.isArray(s.items)&&!!s.window&&
    Date.now()-Date.parse(s.at)>=0&&Date.now()-Date.parse(s.at)<age&&Date.now()-Date.parse(s.fullAt)<86400000;
}
// Share complete Moscow-day windows only. Both views use the same order
// definition and cluster directions. Never join caches by product name.
async function sharedSales(store:Store,window:SalesRange,incremental:boolean){
  if(incremental)return readState<CompleteSales>('idle:'+store.id+':0');
  if(!store.requestSource?.startsWith('idle-'))return null;
  const health=await readState<{recentLastWindow?:SalesRange}>('health:'+store.id);
  const recent=health?.recentLastWindow;
  if(!recent||recent.start>=window.end||recent.end<=window.start)return null;
  return readState<CompleteSales>('sales:'+store.id+':'+recent.start+':'+recent.end);
}
export async function sales(store:Store,window:SalesRange,zone=defaultZone,force=false,incremental=false,liveKey?:string) {
  const key=liveKey??'sales:'+store.id+':'+window.start+':'+window.end+(zone===defaultZone?'':':'+zone);
  const cached=await readState<CompleteSales>(key);
  if(!force&&reusableSales(cached,store,1800000)&&cached.window.start===window.start&&cached.window.end===window.end)return cached;
  const map=new Map<string,SalesLine>(); let cursor=''; const cursors=new Set<string>(),postings=new Set<string>(); let count=0,unmapped=0;
  // Re-read the last two closed Moscow days. A new window always gets a
  // complete scan so late cancellations in the older part are picked up daily.
  let since=window.start,until=window.end,sharedAt='',fullAt='';
  const boundary=Date.parse(window.end)-2*86400000;
  if(incremental&&zone===defaultZone&&cached?.clientId===store.client_id&&
      cached?.window?.start===window.start&&cached.window.end===window.end&&
      boundary>Date.parse(window.start)&&Date.now()-Date.parse(cached.fullAt)<86400000){
    since=new Date(boundary).toISOString();
    fullAt=cached.fullAt;
    const day=localDay(new Date(boundary),zone);
    for(const row of cached.items){
      if(row.date>=day)continue;
      map.set(JSON.stringify([row.offer,row.sku,row.cluster,row.direction,row.date]),row);
      if(row.direction==='to'){
        count+=row.quantity;
        if(row.cluster==='未映射集群')unmapped+=row.quantity;
      }
    }
  }else if(!liveKey&&zone===defaultZone){
    const shared=await sharedSales(store,window,incremental);
    if(reusableSales(shared,store,7200000)){
      const start=shared.window.start>window.start?shared.window.start:window.start;
      const end=shared.window.end<window.end?shared.window.end:window.end;
      // A single covered edge leaves at most one contiguous gap to fetch.
      if(start<end&&(start===window.start||end===window.end)){
        if(start===window.start)since=end;
        else until=start;
        const first=localDay(new Date(start),zone),stop=localDay(new Date(end),zone);
        for(const [i,row] of shared.items.entries()){
          if(row.date<first||row.date>=stop)continue;
          map.set('shared:'+i,row);
          if(row.direction==='to'){
            count+=row.quantity;
            if(row.cluster==='未映射集群')unmapped+=row.quantity;
          }
        }
        sharedAt=shared.at;fullAt=shared.fullAt;
        if(since>=until)await recordPriceReuse(store.client_id,'/v3/posting/fbo/list',store.requestSource??'workbench');
      }
    }
  }
  for(let page=0;since<until&&page<500;page++) {
    const response=await ozon<import('./seller-types').PostingPage>(store,'/v3/posting/fbo/list',{filter:{since,to:new Date(new Date(until).getTime()-1).toISOString()},limit:100,sort_dir:'asc',cursor,with:{analytics_data:true,financial_data:true}});
    if(!Array.isArray(response.postings)) throw new OzonError('新版订单响应格式已变化');
    for(const p of response.postings) {
      if(!p.posting_number) throw new OzonError('订单缺少唯一标识，无法去重');
      if(postings.has(p.posting_number)) continue;postings.add(p.posting_number);
      if(String(p.status).toLowerCase().startsWith('cancel')) continue;
      const created=new Date(p.created_at||p.in_process_at).getTime();
      if(!Number.isFinite(created)) throw new OzonError('订单缺少日期，无法统计同期销量');
      if(created<new Date(since).getTime() || created>=new Date(until).getTime()) continue;
      const date=localDay(new Date(created),zone);
      if(!Array.isArray(p.products)||!p.products.length)throw new OzonError('订单缺少商品明细，已保留上次完整销量');
      for(const product of p.products) {
        const offer=String(product.offer_id||''); if(!offer) throw new OzonError('订单缺少货号');
        const quantity=num(product.quantity);if(quantity===null || quantity<0) throw new OzonError('订单数量无效');
        count+=quantity;
        for(const direction of ['to','from'] as const) {
          const field=direction==='to'?'cluster_to':'cluster_from';
          const raw=p.financial_data?.[field] ?? p.analytics_data?.[field] ?? p[field];
          const cluster=raw===null || raw===undefined || raw===''?'未映射集群':String(typeof raw==='object'?(raw.id??raw.name??'未映射集群'):raw);
          if(cluster==='未映射集群' && direction==='to') unmapped+=quantity;
          const key=JSON.stringify([offer,product.sku,cluster,direction,date]);
          const row=map.get(key)||{offer,sku:String(product.sku??''),name:String(product.name||''),cluster,direction,date,quantity:0};row.quantity+=quantity;map.set(key,row);
        }
      }
    }
    const next=response.cursor||response.next_cursor||'';
    if(response.has_next===false || (response.has_next==null && !next && response.postings.length<100)) break;
    if(!next || cursors.has(next)) throw new OzonError('订单分页未完成或游标重复，未使用部分销量');
    cursor=next;cursors.add(next);
    if(page===499) throw new OzonError('订单超过分页上限，未使用部分销量');
  }
  const at=sharedAt||new Date().toISOString();
  const data={at,clientId:store.client_id,fullAt:fullAt||at,window,items:[...map.values()],count,unmapped};
  await writeState(key,data);return data;
}
