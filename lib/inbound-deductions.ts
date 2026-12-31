import type {StockSnapshot} from './inventory-types';
import {pending,inboundKind,type Plan,type InboundKind} from './replenishment.ts';

type Store={id:string;name:string;client_id:string};
export type DeductionSetting={key:string;revision:number;ignored:boolean};
export const deductionPrefix=(store:Store)=>'plan-deduction:'+JSON.stringify([store.id,store.client_id])+':';
export const deductionKey=(p:Plan)=>p.statusKey??p.id;

// The stock endpoint reports totals, while supply orders identify individual batches.
// Reconcile BEFORE applying exclusions. Otherwise an ignored order would reappear as stock.
export function reconcileInbound(store:Store,plans:Plan[],stock:StockSnapshot|null,clusters:Map<string,string>,settings:DeductionSetting[]){
  const key=(offer:string,cluster:string,kind:InboundKind)=>JSON.stringify([offer,cluster,kind]);
  const covered=new Map<string,number>(),extra=new Map<string,Plan>();
  for(const p of plans){
    if(p.source!=='fbo')continue;
    const original={...p,status:p.baseStatus??p.status,statusMode:'auto' as const};
    const k=key(p.offer,p.cluster,inboundKind(original));
    covered.set(k,(covered.get(k)??0)+pending(original));
  }
  if(stock)for(const item of stock.items){
    const cluster=clusters.get(item.clusterId)||item.cluster;
    for(const kind of ['transit','requested'] as const){
      const qty=item[kind];
      if(qty==null||!Number.isSafeInteger(qty)||qty<=0)continue;
      const k=key(item.offer,cluster,kind);
      let p=extra.get(k);
      if(!p){
        p={id:JSON.stringify(['stock',store.id,item.offer,cluster,kind]),version:0,storeId:store.id,
          storeName:store.name,statusStoreClientId:store.client_id,source:'stock',inboundKind:kind,
          offer:item.offer,cluster,quantity:0,received:0,eta:'',status:kind==='transit'?'shipped':'arranged',
          note:'库存 API · 已扣除同类供货单覆盖量',createdAt:stock.at,updatedAt:stock.at,skus:[]};
        extra.set(k,p);
      }
      p.quantity+=qty;
      if(item.sku&&!p.skus?.includes(item.sku))p.skus?.push(item.sku);
    }
  }
  const result=[...plans];
  for(const [k,p] of extra){
    p.quantity-=covered.get(k)??0;
    if(p.quantity>0)result.push(p);
  }
  const flags=new Map(settings.map(s=>[s.key,s]));
  return result.map(p=>{
    const flag=flags.get(deductionKey(p));
    return {...p,ignored:flag?.ignored??false,deductionRevision:flag?.revision??0};
  });
}
