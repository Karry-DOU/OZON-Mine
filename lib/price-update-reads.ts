import {positivePrice} from './pricing.ts';
import {priceObservationAt} from './ozon-request.ts';
import type {LivePrice,PlatformPrice} from './price-update-engine.ts';

type SellerRead=(path:string,body:unknown)=>Promise<import('./seller-types').SellerPage>;
const batchSize=1000;

/** A full-sync price page can be reused only if it was requested after the write. */
export async function readLivePrices(offers:string[],read:SellerRead,observed?:Map<string,PlatformPrice>){
  const result=new Map<string,LivePrice>();
  const unique=[...new Set(offers)].sort();
  for(let start=0;start<unique.length;start+=batchSize){
    const slice=unique.slice(start,start+batchSize);
    const wanted=new Set(slice);
    const prices=new Map<string,PlatformPrice>();
    if(observed){
      for(const offer of slice){
        const row=observed.get(offer);
        if(row&&row.offer===offer)prices.set(offer,row);
      }
    }else{
      let cursor='';
      const seen=new Set<string>();
      do{
        const page=await read('/v5/product/info/prices',{filter:{offer_id:slice,visibility:'ALL'},limit:batchSize,cursor});
        const observedAt=priceObservationAt(page);
        if(!Array.isArray(page.items))throw new Error('价格响应格式变化');
        for(const row of page.items){
          if(!wanted.has(row.offer_id))continue;
          if(prices.has(row.offer_id))throw new Error('同一货号重复返回价格，需核对');
          prices.set(row.offer_id,{offer:row.offer_id,observedAt,productId:String(row.product_id??''),promo:positivePrice(row.price?.marketing_seller_price),
            base:positivePrice(row.price?.price),currency:String(row.price?.currency_code??''),sku:row.sku?String(row.sku):undefined});
        }
        if(!page.items.length||prices.size===wanted.size)break;
        cursor=page.cursor||'';
        if(cursor&&(seen.has(cursor)||seen.size>=20))throw new Error('价格分页异常');
        seen.add(cursor);
      }while(cursor);
    }
    const missingIdentity:string[]=[];
    for(const row of prices.values()){
      if(row.sku&&/^\d+$/.test(row.sku)&&/^\d+$/.test(row.productId))result.set(row.offer,{...row,sku:row.sku});
      else missingIdentity.push(row.offer);
    }
    if(!missingIdentity.length)continue;
    const info=await read('/v3/product/info/list',{offer_id:missingIdentity});
    if(!Array.isArray(info.items))throw new Error('商品身份响应格式变化');
    const missing=new Set(missingIdentity),seen=new Set<string>();
    for(const row of info.items){
      if(!missing.has(row.offer_id))continue;
      if(seen.has(row.offer_id))throw new Error('同一货号对应多条商品身份，需核对');
      seen.add(row.offer_id);
      const sku=String(row.sku||(row.sources||[]).find((s)=>s.sku)?.sku||'');
      const price=prices.get(row.offer_id)!;
      if(/^\d+$/.test(sku)&&/^\d+$/.test(String(row.id))&&String(row.id)===price.productId)
        result.set(row.offer_id,{...price,sku});
    }
  }
  return result;
}
