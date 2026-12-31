import type {InventorySource} from './inventory-types';
export type ViewScope='cluster'|'store';
export const ALL_CLUSTERS='全部集群';
const sumKnown=(rows:InventorySource[],key:'available'|'transit'|'requested'|'recent'|'comparison'):number|null=>!rows.length||rows.some(r=>r[key]===null||!Number.isFinite(r[key]))?null:rows.reduce((n,r)=>n+(r[key]??0),0);

// Aggregate source measurements, never derived daily rates, coverage, shortages or alerts.
export function aggregateOffers(rows:InventorySource[]):(InventorySource&{scope:'store'})[]{
  const grouped=new Map<string,InventorySource[]>();
  for(const row of rows){const key=JSON.stringify([row.storeId,row.offer]);grouped.set(key,[...(grouped.get(key)||[]),row]);}
  return [...grouped.values()].map(group=>{
    const first=group[0],stock=group.filter(r=>r.hasStock);
    return {
      id:JSON.stringify([first.storeId,'scope','store',first.offer]),scope:'store',storeId:first.storeId,store:first.store,offer:first.offer,name:group.find(r=>r.name)?.name||'',
      cluster:ALL_CLUSTERS,clusterCount:new Set(stock.map(r=>r.cluster)).size,
      available:sumKnown(stock,'available'),transit:sumKnown(stock,'transit'),requested:sumKnown(stock,'requested'),hasStock:stock.length>0,stockAt:first.stockAt,
      recent:sumKnown(group,'recent'),comparison:sumKnown(group,'comparison'),
    };
  });
}
