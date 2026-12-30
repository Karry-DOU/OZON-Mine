import {reply,failure,getStores} from '../../../lib/server';
import {priceOperator,priceUpdatesFor,rememberPricePlan,latestPricePlan,recentPricePlans} from '../../../lib/price-update-server';
import {priceAccessFor} from '../../../lib/account-permissions-server';
import {mayChangeStorePrice} from '../../../lib/account-permissions';
import {clockList,priceClockStatus} from '../../../lib/price-clock-server';
import {readState} from '../../../lib/server';
import {PriceChanged} from '../../../lib/price-update-engine';
export async function GET(request:Request){
  try{
    const user=await priceOperator(request),id=new URL(request.url).searchParams.get('id');
    if(new URL(request.url).searchParams.get('clock')==='1')return reply(await clockList(user.userId));
    const [access,stores]=await Promise.all([priceAccessFor(user),getStores()]);
    const allowedStoreIds=stores.filter(s=>s.enabled&&s.sellerConfigured&&mayChangeStorePrice(access,s.id,s.client_id)).map(s=>s.id);
    const updates=priceUpdatesFor(user,true);
    return reply({canWrite:allowedStoreIds.length>0,isOwner:access.isOwner,allowedStoreIds,
      plan:id?await updates.owned(id,user.userId):await latestPricePlan(user.userId),recent:id?undefined:await recentPricePlans(user.userId)});
  }catch(e){return failure(e);}
}
export async function POST(request:Request){
  try{
    const user=await priceOperator(request);
    if(Number(request.headers.get('content-length')||0)>1500000)throw new Error('选择内容过大');
    const text=await request.text();if(text.length>1500000)throw new Error('选择内容过大');
    const body=JSON.parse(text),writing=['preview','confirm','retry','schedule'].includes(body.action);
    if(writing){const access=await priceAccessFor(user);if(!access.isOwner&&!access.stores.length)return reply({error:'当前账号没有改价权限，请联系所有者授权',code:'PRICE_FORBIDDEN'},403);}
    // Revoked operators can still cancel previews and check their own previous results; these paths cannot write prices.
    const updates=priceUpdatesFor(user,!writing);
    let plan;
    if(body.action==='preview')plan=await updates.preview(body.items,user.userId,body.timed===true,body.daily===true);
    else if(body.action==='confirm'&&body.confirmed===true)plan=await updates.commit(body.id,user.userId);
    else if(body.action==='schedule'&&body.confirmed===true){
      const last=await readState<{at:number}>(priceClockStatus);
      if(!last?.at||Date.now()-last.at>90*60000)throw new Error('云端检查延迟，暂不能新建定时改价');
      plan=await updates.schedule(body.id,user.userId,body.at,body.daily===true,body.ranges);
    }
    else if(body.action==='cancelSchedule'&&body.confirmed===true)plan=await updates.cancelSchedule(body.id,user.userId);
    else if(body.action==='cancel')plan=await updates.cancel(body.id,user.userId);
    else if(body.action==='refresh')plan=await updates.refresh(body.id,user.userId,undefined,{source:'manual-result'});
    else if(body.action==='retry')plan=await updates.retry(body.id,user.userId);
    else throw new Error('操作无效；必须在确认窗口明确确认后才能改价');
    await rememberPricePlan(user.userId,plan.id);
    return reply({plan});
  }catch(e){
    if(e instanceof PriceChanged)return reply({error:e.message,code:'PRICE_CHANGED'},409);
    return failure(e);
  }
}
