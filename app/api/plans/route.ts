import {deliveryKey,type DeliveryRule} from '../../../lib/delivery-minimum';
import { authorize, reply, failure, getStores, readState, compareState, withOperationsLock } from '../../../lib/server';
import { stopKey, type StopPolicy } from '../../../lib/operations';
import { type Plan, validatePlan } from '../../../lib/replenishment';
export async function POST(request:Request) {
  try {
    await authorize(request);
    const body=await request.json() as Parameters<typeof validatePlan>[0]&{receiptConfirmed?:boolean};
    return await withOperationsLock(async()=>{
    const previous=typeof body.id==='string'?await readState<Plan>('plan:'+body.id):null;
    if(previous && body.version!==previous.version) throw new Error('计划已被修改，请刷新后重试；不会重复创建');
    if(previous&&body.status!==previous.status){
      const completedReceipt=body.status==='received'&&body.received===body.quantity&&
        (body.received>previous.received||body.quantity!==previous.quantity)&&body.receiptConfirmed===true;
      if(!completedReceipt)throw new Error('请点击计划当前状态来修改，进度表单仅更新数量与到货信息');
    }
    const store=(await getStores()).find(s=>s.id===body.storeId);
    if(!store || !store.enabled && !previous) throw new Error('新计划需要选择已启用的店铺');
    const plan=validatePlan({...body,storeName:store.name},previous);
    if(!previous||plan.quantity!==previous.quantity||plan.storeId!==previous.storeId||plan.offer!==previous.offer||plan.cluster!==previous.cluster){
      const rule=await readState<DeliveryRule>(deliveryKey({storeId:store.id,clientId:store.client_id,offer:plan.offer}));
      if(rule&&plan.quantity<rule.minimum)throw new Error(plan.offer+' 每次每集群至少送货 '+rule.minimum+' 件');
    }
    if(plan.received>(previous?.received||0) && body.receiptConfirmed!==true) throw new Error('请先核对 Ozon 库存并确认本次入库数量');
    if(!previous) {
      if((await readState<StopPolicy>(stopKey(plan.storeId,plan.offer)))?.stopped)throw new Error('该货号已停售，请先恢复补货');
      const inventory=await readState<import('../../../lib/inventory-types').StockSnapshot>('inventory:'+store.id);
      if(!inventory?.items.some((r)=>r.offer===plan.offer&&r.cluster===plan.cluster)) throw new Error('该货号与集群尚无库存映射，请先成功同步库存');
    }
    if(!await compareState('plan:'+plan.id,plan,previous)) throw new Error('计划已被修改或保存，请刷新后重试；不会重复创建');
    return reply({plan});
    });
  }catch(e){return failure(e);}
}
