import type {SyncedOrder} from './fbo-sync';
import {moscowDay,type Plan} from './replenishment.ts';
import {supplyStatus} from './fbo-supplies.ts';

const closed=new Set(['COMPLETED','CANCELLED','OVERDUE']);
type PlanStore={id:string;name:string};

export function mergeSupplyPlans(store:PlanStore,orders:SyncedOrder[],local:Plan[],clusters:Map<string,string>,includeClosed=false):Plan[]{
  const indexed=new Map<string,Plan[]>();
  for(const plan of local){
    if(!plan.externalBatch)continue;
    const list=indexed.get(plan.externalBatch)??[];
    list.push(plan);
    indexed.set(plan.externalBatch,list);
  }
  const replaced=new Set<string>(),merged:Plan[]=[];
  for(const order of orders){
    if(closed.has(order.state)){
      for(const batch of [order.number,...order.supplies.map(s=>s.id)]){
        for(const p of indexed.get(batch)??[])if(p.status==='arranged'||p.status==='shipped')replaced.add(p.id);
      }
      if(!includeClosed)continue;
    }
    for(const supply of order.supplies){
      const batches=new Set([supply.id]);
      if(order.supplies.length===1)batches.add(order.number);
      const matches=Array.from(batches).flatMap(batch=>indexed.get(batch)??[]);
      const items=order.items[supply.id];
      if(!closed.has(supply.state)&&!items)continue;
      for(const p of matches)if(p.status==='arranged'||p.status==='shipped')replaced.add(p.id);
      if(closed.has(supply.state)&&!includeClosed)continue;
      const quantities=new Map<string,{quantity:number;skus:Set<string>}>();
      for(const item of items??[]){
        const offer=item.offer||('未匹配货号 · SKU '+item.sku);
        const group=quantities.get(offer)??{quantity:0,skus:new Set<string>()};
        group.quantity+=item.quantity;
        group.skus.add(item.sku||'');
        quantities.set(offer,group);
      }
      for(const [offer,{quantity,skus}] of quantities){
        if(quantity<=0)continue;
        const linked=matches.filter(p=>p.offer===offer&&p.status!=='cancelled')
          .sort((a,b)=>b.received-a.received||a.eta.localeCompare(b.eta)||a.id.localeCompare(b.id));
        const slot=Date.parse(order.slot);
        const eta=Number.isFinite(slot)?moscowDay(new Date(slot)):'';
        const cluster=clusters.get(supply.clusterId);
        const state=closed.has(order.state)?order.state:supply.state||order.state;
        const base:Plan={id:JSON.stringify(['fbo',store.id,order.id,supply.id,offer]),version:0,storeId:store.id,storeName:store.name,
          source:'fbo',inboundKind:state==='READY_TO_SUPPLY'&&eta?'transit':undefined,fboOrderId:order.id,fboOrderNumber:order.number,fboSupplyId:supply.id,offer,skus:[...skus],quantity,received:0,cluster:cluster||(supply.clusterId?'集群 '+supply.clusterId:'未映射集群'),eta,
          status:closed.has(state)?state==='COMPLETED'?'received':'cancelled':['ACCEPTED_AT_SUPPLY_WAREHOUSE','IN_TRANSIT_TO_STORAGE_WAREHOUSE','ACCEPTANCE_AT_STORAGE_WAREHOUSE','REPORTS_CONFIRMATION_WAITING','REPORT_REJECTED'].includes(state)?'shipped':'arranged',note:'FBO · '+supplyStatus(state)+' · 供货单 '+order.number,
          externalBatch:supply.id,createdAt:order.created,updatedAt:order.updated};
        // Apply receipts before allocating the remaining platform quantity to local ETAs.
        const received=Math.min(quantity,linked.reduce((sum,p)=>sum+p.received,0));
        let left=quantity-received,receipts=received;
        for(const p of linked){
          const done=Math.min(receipts,p.received);
          receipts-=done;
          const open=Math.min(left,Math.max(0,p.quantity-p.received));
          left-=open;
          replaced.add(p.id);
          if(open+done>0)merged.push({...base,id:base.id+'|'+p.id,statusKey:p.id,linkedLocalPlanId:p.id,quantity:open+done,received:done,
            eta:p.eta||eta,cluster:cluster||p.cluster,status:open>0||closed.has(state)?base.status:'received'});
        }
        // Ozon may resolve an initially unmapped offer on a later run. Use the
        // source SKU set for status identity; distinct shipments still never collide.
        const sourceSkus=[...skus].filter(Boolean).sort();
        const key=sourceSkus.length?JSON.stringify(['fbo',store.id,order.id,supply.id,'sku',...sourceSkus]):base.id;
        if(left>0)merged.push({...base,statusKey:key,quantity:left,cluster:cluster||(linked.length===1?linked[0].cluster:base.cluster),eta:eta||(linked.length===1?linked[0].eta:'')});
      }
    }
  }
  return [...local.filter(p=>!replaced.has(p.id)),...merged];
}
