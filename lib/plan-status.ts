import {mergeSupplyPlans} from './fbo-plans.ts';
import {supplyStatus} from './fbo-supplies.ts';
import type {Plan,PlanState} from './replenishment';
import type {SyncedOrder} from './fbo-sync';

export type StatusStore={id:string;client_id:string;name:string};
export type StatusControl={key:string;revision:number;manual:PlanState|null;fallback:PlanState;synced:PlanState|null;snapshot:Plan};
export type PlanStatusEvent={id:number;planId:string;action:'manual'|'restore';before:PlanState;after:PlanState;actor:string;at:string};
export const planKey=(plan:Plan)=>plan.statusKey??plan.id;
export const isPlanState=(state:unknown):state is PlanState=>['arranged','shipped','received','cancelled'].includes(state as string);
export class PlanStatusConflict extends Error {}

export function projectPlanStatuses(store:StatusStore,orders:SyncedOrder[],local:Plan[],clusters:Map<string,string>,controls:StatusControl[]){
  const current=mergeSupplyPlans(store,orders,local,clusters);
  const byKey=new Map(current.map(p=>[planKey(p),p]));
  const controlByKey=new Map(controls.map(c=>[c.key,c]));
  const observed=new Map<string,Plan>();
  const candidates=controls.length?mergeSupplyPlans(store,orders,local,clusters,true):current;
  for(const p of candidates)if(p.source==='fbo')observed.set(planKey(p),p);
  const byOrder=new Map(orders.map(o=>[o.id,o]));
  for(const c of controls){
    let p=observed.get(c.key);
    if(!p&&c.snapshot.fboOrderId){
      // A completed supply can omit its bundle. Only the exact, previously linked
      // order and supply may close that plan; the offer or display name alone cannot.
      const order=byOrder.get(c.snapshot.fboOrderId);
      const supply=order?.supplies.find(s=>s.id===c.snapshot.fboSupplyId);
      const terminal=['COMPLETED','CANCELLED','OVERDUE'];
      const state=order&&terminal.includes(order.state)?order.state:supply?.state;
      if(order&&state&&terminal.includes(state)){
        p={...c.snapshot,status:state==='COMPLETED'?'received':'cancelled',
          updatedAt:order.updated,note:'FBO · '+supplyStatus(state)+' · 供货单 '+order.number};
        observed.set(c.key,p);
      }
    }
    if(p&&!byKey.get(c.key)?.source)byKey.set(c.key,p);
    if(!byKey.has(c.key)){
      // Keep the operator's record and history when the item disappears from the feed.
      // A historical quantity absent from the published roster is not new inbound stock.
      byKey.set(c.key,{...(p??c.snapshot),sourceUnavailable:!p});
    }
  }
  function decorate(p:Plan):Plan{
    const key=planKey(p),c=controlByKey.get(key);
    const synced=observed.get(key)?.status??c?.synced??null;
    const completedReceipt=!p.source&&c&&p.version>c.snapshot.version&&p.status==='received'&&p.received===p.quantity;
    return {...p,statusKey:key,statusStoreClientId:store.client_id,baseStatus:p.status,
      syncedStatus:synced,statusMode:c?.manual?'manual':'auto',statusRevision:c?.revision??0,
      status:c?.manual??synced??(completedReceipt?p.status:c?.fallback)??p.status};
  }
  const plans=Array.from(byKey.values(),decorate);
  const localPlans=local.map(decorate);
  return {plans,localPlans,observed,byKey:new Map([...localPlans,...plans].map(p=>[planKey(p),p]))};
}
