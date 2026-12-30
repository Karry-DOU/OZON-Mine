import {authorize,reply,failure,getStores,readState,compareState,withOperationsLock} from '../../../lib/server';
import {stopKey,type StopPolicy} from '../../../lib/operations';
export async function POST(request:Request) {
  try {
    await authorize(request);const body=await request.json() as Record<string,unknown>;
    return await withOperationsLock(async()=>{
      if(typeof body.storeId!=='string'||typeof body.offer!=='string'||!body.offer.trim()||body.offer.length>200||typeof body.stopped!=='boolean'||typeof body.reason!=='string'||body.reason.trim().length>300||body.stopped&&!body.reason.trim())throw new Error('请选择货号并填写停售原因（最多 300 字）');
      const key=stopKey(body.storeId,body.offer),previous=await readState<StopPolicy>(key);
      if((previous?.version||0)!==body.version)throw new Error('停售设置已改变，请刷新后重试');
      const store=(await getStores()).find(s=>s.id===body.storeId);
      if(!store&&!previous)throw new Error('店铺不存在');
      const inventory=await readState<import('../../../lib/inventory-types').StockSnapshot>('inventory:'+body.storeId);
      if(!previous&&!inventory?.items.some((r)=>r.offer===body.offer))throw new Error('请先同步该货号的库存');
      const policy:StopPolicy={storeId:body.storeId,offer:body.offer,stopped:body.stopped,reason:body.reason.trim(),version:(previous?.version||0)+1,updatedAt:new Date().toISOString()};
      if(!await compareState(key,policy,previous))throw new Error('设置已改变，请刷新重试');
      return reply({policy});
    });
  }catch(e){return failure(e);}
}
