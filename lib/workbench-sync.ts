import type {Health,SalesSnapshot,StockSnapshot,Catalog} from './inventory-types';
import {acquire,compareState,getSettings,readState,removeState,writeState,type Store} from './server';
import {windows} from './model';
import {freezeStockWeek} from './stock-weekly-snapshot';
import {inventory,sales} from './ozon';
import {OzonRateLimitError} from './ozon-request';
import {defaultZone,rankAdvice,reportingPeriod} from './operating-day';

export const syncParts=['inventory','recent','comparison','advice'] as const;
type Part=typeof syncParts[number];
const interval=30*60*1000;
type Range=ReturnType<typeof windows>;
// Closed windows can still receive cancellations. Revisit recent orders more
// often than historical comparisons, and invalidate both on a date change.
function lifetime(part:Part){
  if(part==='recent')return 2*3600000;
  if(part==='comparison')return 24*3600000;
  return interval;
}
function reusable(part:Part,range:Range,health:Health|null,signature:string,now:number){
  if(health?.[`${part}Signature`]!==signature)return false;
  if(health[`${part}RetryAt`])return health[`${part}RetryAt`]>now;
  if(health[`${part}Error`])return now-Date.parse(health[`${part}AttemptAt`]??health[`${part}CheckedAt`])<interval-1000;
  // Time the slot from the previous start, not the last page's completion.
  const since=Date.parse(health[`${part}StartedAt`]??health[`${part}SuccessAt`]);
  return now-since<lifetime(part)-1000;
}
export function dueParts(store:Store,range:Range,health:Health|null,day:string,available:Record<Part,boolean>){
  const signatures={inventory:store.client_id,recent:JSON.stringify(range.recent),comparison:JSON.stringify(range.comparison),advice:adviceKey(store,day)};
  return syncParts.filter(part=>{
    if(part==='advice'&&available.advice)return false;
    if(!available[part]&&!health?.[`${part}Error`])return true;
    return !reusable(part,range,health,signatures[part],Date.now());
  });
}
export function adviceKey(store:Store,day:string){return ['operating-advice',store.client_id,store.timezone||defaultZone,day].join(':');}
async function dailyAdvice(store:Store,period:ReturnType<typeof reportingPeriod>,recent:{start:string;end:string}){
  const key=adviceKey(store,period.day);
  if(await readState(key))return;
  const reusable=period.zone===defaultZone&&recent.start<=period.start&&recent.end===period.end;
  const data=reusable?await readState<SalesSnapshot>('sales:'+store.id+':'+recent.start+':'+recent.end):null;
  const source=data??await sales(store,{start:period.start,end:period.end},period.zone);
  const [stock,catalog]=await Promise.all([readState<StockSnapshot>('inventory:'+store.id),readState<Catalog>('catalog:'+store.id)]);
  const freshStock=stock&&Date.now()-Date.parse(stock.at)<interval*2?stock:null;
  const report={day:period.day,first:period.first,zone:period.zone,at:new Date().toISOString(),stockAt:freshStock?.at??null,
    rows:rankAdvice(source.items,freshStock?.items??[],catalog?.items??[],period)};
  await compareState(key,report,null);
}
export async function runPart(store:Store,part:Part,force=false){
  const lock='workbench:'+store.id;
  if(!await acquire(lock,900000))return {busy:true};
  try{
    const range=windows(await getSettings()),period=part==='advice'?reportingPeriod(new Date(),store.timezone||defaultZone):null;
    const signature=part==='advice'?adviceKey(store,period!.day):part==='inventory'?store.client_id:JSON.stringify(range[part]);
    const key='health:'+store.id,health:Health=await readState<Health>(key)??{};
    const same=health[`${part}Signature`]===signature,now=Date.now(),last=Date.parse(health[`${part}CheckedAt`]);
    const retryAt=health[`${part}RetryAt`];
    if(same&&retryAt>now)return {cooldown:true,retryAt:Number(retryAt)};
    const retryFailure=force&&health[`${part}Error`];
    if(same&&((!retryAt&&now-last<10000)||(!retryFailure&&reusable(part,range,health,signature,now)))){
      if(health[`${part}Error`])throw new Error(health[`${part}Error`]);
      const snapshot=part==='inventory'?'inventory:'+store.id:part==='advice'?signature:'sales:'+store.id+':'+range[part].start+':'+range[part].end;
      const cached=await readState<{clientId?:string}>(snapshot);
      if(cached&&((part!=='recent'&&part!=='comparison')||cached.clientId===store.client_id))return {cached:true};
    }
    try{
      if(part==='inventory'){
        const stock=await inventory(store);
        await freezeStockWeek(store,stock,compareState);
      }
      else if(part==='advice')await dailyAdvice(store,period!,range.recent);
      else await sales(store,range[part],defaultZone,true,part==='recent');
    }catch(e){
      health[`${part}AttemptAt`]=new Date(now).toISOString();
      health[`${part}Error`]=e instanceof Error?e.message:'同步失败';
      if(e instanceof OzonRateLimitError){health[`${part}RetryAt`]=e.retryAt;health[`${part}Endpoint`]=e.endpoint;}
      else delete health[`${part}RetryAt`];
      health[`${part}CheckedAt`]=new Date().toISOString();health[`${part}Signature`]=signature;
      await writeState(key,health);throw e;
    }
    const at=new Date().toISOString();
    if(part==='recent'||part==='comparison')health[`${part}LastWindow`]=range[part];
    delete health[`${part}Error`];delete health[`${part}AttemptAt`];delete health[`${part}RetryAt`];delete health[`${part}Endpoint`];health[`${part}StartedAt`]=new Date(now).toISOString();health[`${part}SuccessAt`]=at;health[`${part}CheckedAt`]=at;health[`${part}Signature`]=signature;
    if(part!=='advice'&&(['inventory','recent','comparison'] as const).every(p=>!health[`${p}Error`]&&
      reusable(p,range,health,p==='inventory'?store.client_id:JSON.stringify(range[p]),Date.now()))){
      health.lastSuccessAt=at;health.lastCompleteRange=range;
    }
    await writeState(key,health);
    return {ok:true};
  }finally{await removeState('lock:'+lock);}
}
