import {authorize,failure,getStores,readState,reply,reportLease,writeState,pruneState} from '../../../lib/server';
import {ozon} from '../../../lib/ozon';
import {billingDays,type Entry} from '../../../lib/order-finance';
import {readAccrualDay} from '../../../lib/finance-accrual';

type Snapshot={at:number; entries:Entry[]};
const moscow=(days=0)=>new Date(Date.now()+10800000-days*86400000).toISOString().slice(0,10);

export async function POST(request:Request){
  try{
    await authorize(request);
    const {storeId,day,manual,cacheOnly}=await request.json() as {storeId:string;day:string;manual?:boolean;cacheOnly?:boolean};
    if(typeof day!=='string')throw new Error('缺少计费日期');
    billingDays(day,day);
    if(day>moscow())throw new Error('计费日期不能晚于今天');
    const store=(await getStores()).find(s=>s.enabled&&s.id===storeId);
    if(!store)throw new Error('店铺不存在或已停用');
    const prefix='finance-day:v1:'+store.client_id+':',key=prefix+day;
    const old=await readState<Snapshot>(key);
    if(cacheOnly===true)return old?reply(old):reply({error:'已限流，账单缓存不完整，请稍后重试'},429);
    const ttl=day===moscow()?3600000:day>=moscow(2)?6*3600000:86400000;
    if(old&&Date.now()-old.at<(manual===true?30000:ttl))return reply(old);
    const lock=await reportLease(key);
    if(!lock){
      if(old)return reply({...old,warning:'其他页面正在同步，显示缓存'});
      return reply({error:'该日账单正在同步，请稍后重试'},409);
    }
    try{
      const latest=await readState<Snapshot>(key);
      if(latest&&latest.at!==(old?.at))return reply(latest);
      const entries=await readAccrualDay(day,async last_id=>{
        await lock.renew();
        return ozon({...store,requestSource:manual?'finance-manual':'finance-view'},
          '/v1/finance/accrual/by-day',{date:day,last_id});
      });
      const snapshot={at:Date.now(),entries};
      if(day>=moscow(90)&&new TextEncoder().encode(JSON.stringify(snapshot)).length<1800000){
        await writeState(key,snapshot);
        if(day===moscow(1))await pruneState(prefix,moscow(90));
      }
      return reply(snapshot);
    }catch(error){
      const result=failure(error);
      if(!old)return result;
      const problem=await result.json() as {error:string;rateLimited?:boolean};
      return reply({...old,warning:problem.error,rateLimited:problem.rateLimited});
    }finally{await lock.release();}
  }catch(error){return failure(error);}
}
