import {sellerStore} from '../../../lib/shop-vault';
import {reconcileStorePriceUpdates} from '../../../lib/price-update-server';
import {readState,authorize,reply,failure,getStores} from '../../../lib/server';
import {cachedPriceItems,priceView,saveManufacturerPrices,savePriceTarget,syncPriceCycle,priceHistory,savePriceAlertPercent} from '../../../lib/pricing-server';
import {priceRequestStats} from '../../../lib/ozon-request-server';
function selectedOffers(input:unknown):string[]{
  if(!Array.isArray(input)||!input.length||input.length>2000||input.some(s=>typeof s!=='string'||!s.trim()||s.length>512))throw new Error('请选择有效的货号');
  return [...new Set<string>(input)];
}
async function selected(id:unknown){
  const store=(await getStores()).find(s=>s.enabled&&s.id===id);
  if(!store)throw new Error('店铺不存在或已停用');
  return store;
}
export async function GET(request:Request){
  try{
    await authorize(request);
    const p=new URL(request.url).searchParams,store=await selected(p.get('id'));
    if(p.get('stats')==='1'){
      const rows=await priceRequestStats(store.client_id,7);
      return reply({days:7,rows:rows.map(r=>({...r,rateLimited:r.limited}))});
    }
    if(p.has('offer'))return reply(await priceHistory(store,p.get('offer')!,p));
    const view=await priceView(store);
    if(view.snapshot)return reply(view);
    const data=await readState<import('../../../lib/live-ozon').LivePrices>('ozon-live:v1:'+encodeURIComponent(store.id)+':prices');
    const rows=data?.items.map((r)=>({offer:r.offer,site:null,base:r.price,promo:r.promo??null,siteCurrency:r.currency||'',promoCurrency:r.currency||''}));
    return reply({...view,snapshot:data?{at:data.at,rows}:null,syncState:data?'ok':'idle',promoAt:rows?.some((r)=>r.promo!=null)?data?.at:null,siteAt:null});
  }catch(e){return failure(e);}
}
export async function POST(request:Request){
  try{
    await authorize(request);
    const body=await request.json() as Record<string,unknown>&{offer:string};
    const store=await sellerStore(await selected(body.id));
    if(body.action==='cached-items')return reply(await cachedPriceItems(store,selectedOffers(body.offers)));
    if(body.action==='recheck'){const result=await reconcileStorePriceUpdates(store,'manual-check',undefined,body.offers===undefined?undefined:selectedOffers(body.offers));return reply({...result,view:await priceView(store)});}
    if(body.action==='sync')return reply(await syncPriceCycle(store,body.source==='manual'||body.force===true?'manual':'poll',body.continuation===true));
    if(body.action==='manufacturer-prices')return reply(await saveManufacturerPrices(store,body.records));
    if(body.action==='alert-percent')return reply(await savePriceAlertPercent(store,body.percent));
    if(body.action!=='target')throw new Error('操作无效');
    await savePriceTarget(store,body.offer,body.amount,body.currency);
    return reply({ok:true});
  }catch(e){return failure(e);}
}
