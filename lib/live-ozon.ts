import {getStores,readState,compareState,writeState,reply} from './server';
import {freezeStockWeek} from './stock-weekly-snapshot';
import type {StockItem} from './inventory-types';
import {withShopKey} from './shop-vault';
const modules=['products','stock','prices'];
class Problem extends Error{}
export type LivePrices={at:string;items:{offer:string;price:number|null;promo:number|null;currency?:string}[]};
const check=<T>(a:T[]):T[]=>{if(!Array.isArray(a))throw new Problem('返回格式变化');return a};
const num=(x:unknown)=>x==null||x===''||!Number.isFinite(Number(x))?null:Number(x);
const base='ozon-live:v1:';
const key=(id:string,m:string)=>base+encodeURIComponent(id)+':'+m;
async function ask<T>(url:string,headers:Record<string,string>,body?:unknown){
 for(let i=0;;i++){
  const r=await fetch(url,{method:body?'POST':'GET',headers:{...headers,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'manual',signal:AbortSignal.timeout(18000)});
  if(r.ok)return await r.json() as T;
  const retry=Number(r.headers.get('Retry-After')||2);
  if(i<2&&[429,500,502,503,504].includes(r.status)&&retry<=15){await new Promise(done=>setTimeout(done,Math.max(4*(i+1),retry)*1000));continue}
  throw new Problem('HTTP '+r.status+(({401:' 凭据无效',403:' 接口拒绝访问',429:' 限流，请稍后重试'} as Record<number,string>)[r.status]||''));
 }
}
async function collect(name:string,m:string){

 return withShopKey(name,m==='ads'?'performance':'seller',async(id,secret)=>{
  const post=<T=import('./seller-types').SellerPage>(path:string,b:unknown)=>ask<T>('https://api-seller.ozon.ru'+path,{'Client-Id':id,'Api-Key':secret},b);
  if(m==='products'||m==='stock'){
   let last_id='';
   const products=new Map<number,import('./inventory-types').CatalogItem>();
   for(let i=0;;i++){
    const data=(await post<import('./seller-types').ProductList>('/v3/product/list',{filter:{visibility:'ALL'},limit:1000,last_id})).result;
    const ids=check(data.items).map(p=>String(p.product_id));
    if(ids.length){
     const info=check((await post('/v3/product/info/list',{product_id:ids})).items);
     if(info.length!==ids.length)throw new Problem('商品详情不全');
     for(const p of info)for(const sku of [p.sku,...(p.sources||[]).map((s)=>s.sku)])if(sku)products.set(Number(sku),{sku:String(sku),offer:p.offer_id,name:p.name});
    }
    if(ids.length<1000)break;
    if(!data.last_id||last_id===data.last_id||i>12)throw new Problem('商品分页异常');
    last_id=data.last_id;
   }
   if(m==='products')return {items:[...products.values()],kind:'products' as const};
   const items:StockItem[]=[];
   const ids=[...products.keys()];
   const seenStock=new Set();
   for(let i=0;i<ids.length;i+=25){
    if(i)await new Promise(done=>setTimeout(done,3800));
    const skus=ids.slice(i,i+25);
    for(const r of check((await post<{items:import('./seller-types').StockInfo[]}>('/v1/analytics/stocks',{skus})).items)){
      if(!skus.includes(Number(r.sku)))throw new Problem('库存 SKU 不匹配');
      const uid=JSON.stringify([r.sku,r.cluster_id??r.cluster_name,r.warehouse_id??r.warehouse_name]);
      if(seenStock.has(uid))throw new Problem('库存响应重复，保留上次快照');
      seenStock.add(uid);
      items.push({...products.get(Number(r.sku))!,clusterId:String(r.cluster_id??''),cluster:r.cluster_name||'未映射集群',warehouse:String(r.warehouse_id??r.warehouse_name??''),available:num(r.available_stock_count),transit:num(r.transit_stock_count??r.inbound_replenishment),requested:num(r.requested_stock_count)});
    }
   }
   if(ids.length&&!items.some(r=>r.available!=null))throw new Problem('没有有效库存');
   return {items,kind:'stock' as const};
  }
  if(m==='prices'){
   const items=[];
   let cursor='';
   for(let i=0;;i++){
    const page=await post('/v5/product/info/prices',{filter:{visibility:'ALL'},limit:1000,cursor});
    for(const p of check(page.items))items.push({offer:p.offer_id,price:num(p.price?.price),promo:num(p.price?.marketing_seller_price),currency:p.price?.currency_code??p.currency_code});
    if(page.items.length<1000)break;
    if(!page.cursor||cursor===page.cursor||i>=12)throw new Problem('价格分页异常');
    cursor=page.cursor;
   }
   return {items,kind:'prices' as const};
  }
  throw new Problem('未知模块');
 });
}
export async function live(input:{id:string;m:string}){
 const stores=await getStores();
 const tasks=stores.flatMap(s=>modules.filter(m=>m==='ads'?s.performanceConfigured:s.sellerConfigured).map(m=>({id:s.id,name:s.name,m})));
 const task=tasks.find(t=>t.id===input.id&&t.m===input.m);
 if(!task)return reply({ok:false,error:'请先配置接口'},400);
 const k=key(task.id,task.m),lock=k+':lock',old=await readState<{until:number}>(lock),lease={until:Date.now()+120000};
 if((old?.until??0)>Date.now()||!await compareState(lock,lease,old))return reply({ok:true,error:'正在同步，请稍后刷新'});
 try{
  const result=await collect(task.name,task.m);
  const at=new Date().toISOString(),value={items:result.items,at,shop:task.name};
  if(new TextEncoder().encode(JSON.stringify(value)).length>1750000)throw new Problem('快照过大，保留上次结果');
  if(result.kind==='stock'){
    await writeState('inventory-history:'+task.id+':'+at,value);
    await writeState('inventory:'+task.id,value);
    await freezeStockWeek(task,{at,items:result.items},compareState);
  }
  if(task.m==='products')await writeState('catalog:'+task.id,value);
  await writeState(k,value);
  return reply({ok:true,at,count:value.items.length});
 }catch(e){
  return reply({ok:true,error:e instanceof Problem?e.message:e instanceof Error&&e.name==='TimeoutError'?'请求超时':'接口请求失败或数据格式异常'});
 }finally{await compareState(lock,{until:0},lease)}
}

