import {mayChangeStorePrice,type PriceAccess} from './account-permissions.ts';
import type {PriceDeps} from './price-update-engine.ts';
export function restrictPriceOperations(deps:PriceDeps,access:()=>Promise<PriceAccess>,readOnly=false):PriceDeps{
  return {...deps,
    context:async id=>{
      const shop=await deps.context(id);
      if(!shop)return;
      return readOnly||mayChangeStorePrice(await access(),shop.id,shop.clientId)?shop:undefined;
    },
    send:async(shop,items,dispatch)=>{
      // Fresh authorization at each external write boundary; no cached permission from the preview.
      if(readOnly||!mayChangeStorePrice(await access(),shop.id,shop.clientId))return {kind:'rejected',reason:'该店铺的改价权限已撤销或变更，未发送改价请求'};
      return deps.send(shop,items,dispatch);
    },
  };
}
