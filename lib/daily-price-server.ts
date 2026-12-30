import {readState,stateRange,getStores,reportLease,type Store} from './server';
import {mayChangeStorePrice} from './account-permissions';
import {scheduledPriceAccess} from './account-permissions-server';
import {syncPrices} from './pricing-server';
import {advanceDaily} from './price-clock-server';
import {PRICE_CLOCK_GRACE} from './price-clock';
import {dailyDue,dailyChild,type DailySource} from './daily-price';
import {sellerStore} from './shop-vault';
import {credentialTag} from './price-update-server';
import type {PricePlan} from './price-update';
import type {PriceRow} from './pricing';

type Snapshot={reportStartedAt?:string;priceScanStartedAt?:string;siteAt?:string|null;rows:PriceRow[]};
async function freshRows(store:Store,due:number){
 const s=await readState<Snapshot>('price-snapshot:'+store.client_id);
 if(s&&s.siteAt!==null&&Date.parse(s.reportStartedAt??'')>=due&&Date.parse(s.priceScanStartedAt??'')>=due)return s.rows;
}
export async function prepareDaily(parent:PricePlan){
 const lease=await reportLease('price-daily:'+parent.id);
 if(!lease)throw Error('每日计划正在处理');
 try{
  const due=dailyDue(parent.scheduledAt!,Date.now()),sources=new Map<string,DailySource>();
  const [stores,access]=await Promise.all([getStores(),scheduledPriceAccess(parent.owner)]);
  const items=parent.items.filter(i=>i.state==='ready');
  const groups=Array.from(new Set(items.map(i=>i.storeId)));
  let next=Infinity;
  for(const id of groups){
   if(Date.now()>=due+PRICE_CLOCK_GRACE)break;
   const src:DailySource={blocked:new Map(),rows:new Map()};
   sources.set(id,src);
   const shop=stores.find(s=>s.id===id&&s.enabled),batch=items.filter(i=>i.storeId===id);
   if(!shop?.sellerConfigured||!mayChangeStorePrice(access,id,shop.client_id)||batch[0].clientId!==shop.client_id||batch[0].credentialTag!==await credentialTag(await sellerStore(shop))){
    src.error='店铺、凭据或改价权限已变化';continue;
   }
   try{
    const targets=await stateRange<{offer:string}>('price-target:'+shop.client_id+':');
    const saved=new Map(targets.map(t=>[t.offer,JSON.stringify(t)]));
    const fences=new Set((await stateRange<{offer:string}>('price-write-fence:'+shop.client_id+':')).map(f=>f.offer));
    for(const r of batch){
     if(saved.get(r.offer)!==r.savedTarget)src.blocked.set(r.offer,'固定目标网站价已变更，请重建规则');
     else if(fences.has(r.offer))src.blocked.set(r.offer,'上次改价待核实');
    }
    if(src.blocked.size===batch.length)continue;
    let rows=await freshRows(shop,due);
    if(!rows){
     const result=await syncPrices(shop,false,'daily-price',false,due);
     if(result.pending&&'nextCheckAt' in result){
      next=Math.min(next,Date.parse(result.nextCheckAt));src.error='本次报表未就绪，未使用旧折扣';continue;
     }
     rows=await freshRows(shop,due);
     if(!rows){
      src.error=('error' in result&&result.error)||'本次报表不够新，未使用旧折扣';continue;
     }
    }
    src.rows=new Map(rows.map(row=>[row.offer,row]));
   }catch{src.error='价格同步失败，未使用旧折扣';}
  }
  if(Number.isFinite(next)&&Date.now()<due+PRICE_CLOCK_GRACE-60000){
   return {wait:Math.max(5,Math.ceil((next-Date.now())/1000))};
  }
  const child=dailyChild(parent,due,Date.now(),sources);
  await lease.renew();
  if(!await advanceDaily(parent,child))throw Error('计划已变更或已取消');
  return {child};
 }finally{await lease.release();}
}
