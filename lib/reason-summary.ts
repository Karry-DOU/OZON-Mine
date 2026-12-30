import type {Bill} from './order-finance.ts';
import type {SkuCategoryProduct} from './sku-categories.ts';

type CatalogOffer=Pick<SkuCategoryProduct,'storeId'|'clientId'|'sku'|'offer'>;
type ActiveStore={id:string;client_id:string};
// Keep lookup scoped to the current store connection, including historical SKUs.
export function productOffers(stores:ActiveStore[],catalog:CatalogOffer[],entries:Bill[]){
  const clients=new Map(stores.map(s=>[s.id,s.client_id]));
  const offers=new Map<string,string>(),fallback=new Map<string,string>();
  const key=(store:string,sku:string)=>JSON.stringify([store,sku]);
  for(const p of catalog){
    if(p.sku&&p.offer?.trim()&&clients.get(p.storeId)===p.clientId)
      offers.set(key(p.storeId,p.sku),p.offer.trim());
  }
  for(const bill of entries)for(const entry of bill.entries)for(const charge of entry.charges){
    const offer=charge.offer?.trim();
    if(!charge.sku||!offer)continue;
    const id=key(bill.storeId,charge.sku);
    fallback.set(id,fallback.has(id)&&fallback.get(id)!==offer?'':offer);
  }
  return (store:string,sku:string)=>offers.get(key(store,sku))||fallback.get(key(store,sku))||'';
}

export function reasonShares(labels:string[]){
  const counts=new Map<string,number>();
  for(const label of labels)counts.set(label,(counts.get(label)??0)+1);
  const total=labels.length;
  const items=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN'))
    .map(([label,count])=>({label,count,share:count/total}));
  return {items,total};
}

export function billReasons(bill:Bill,byFee:boolean){
  if(!bill.reasons.length)return [];
  if(!byFee)return [...new Set(bill.reasons)];
  if(bill.unresolved)return ['未拆分流水'];
  let max=0,winner='未提供';
  for(const [name,amount] of bill.fees){
    if(amount>max){max=amount;winner=name;}
    else if(amount===max)winner='多项并列最高';
  }
  return [winner];
}
