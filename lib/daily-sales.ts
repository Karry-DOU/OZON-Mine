import {acquire,getSettings,getStores,readState,removeState,reply,type Store} from './server';
import {windows} from './model';
import {localDay} from './operating-day';
import {sales} from './ozon';
import {runPart} from './workbench-sync';

type Snapshot={at:string;clientId:string;window:{start:string;end:string};items:{
  offer:string;sku:string;direction:string;date:string;quantity:number
}[]};
const liveKey=(store:Store)=>'sales-live:'+store.id;

// Keep today's partial day separate from replenishment's closed-day window.
export async function refreshDaily(store:Store,part:string,manual:boolean){
  if(part==='recent')return reply(await runPart(store,'recent',manual));
  if(part!=='today')return reply({error:'销量日期范围无效'},400);
  const lock='workbench:'+store.id;
  if(!await acquire(lock,180000))return reply({busy:true});
  try{
    const now=new Date(),start=windows(await getSettings(),now).recent.end;
    const key=liveKey(store),prev=await readState<Snapshot>(key);
    if(prev?.clientId===store.client_id&&prev.window.start===start&&
      now.getTime()-Date.parse(prev.at)<(manual?10000:30*60000))return reply({cached:true});
    await sales(store,{start,end:now.toISOString()},undefined,true,false,key);
    return reply({ok:true});
  }finally{await removeState('lock:'+lock)}
}

export async function dailySales(canSync:boolean){
  const range=windows(await getSettings()).recent;
  const today=localDay(new Date(range.end)),first=localDay(new Date(range.start));
  const shops=await Promise.all((await getStores()).filter(s=>s.enabled).map(async s=>{
    const [recent,current]=await Promise.all([
      readState<Snapshot>('sales:'+s.id+':'+range.start+':'+range.end),
      readState<Snapshot>(liveKey(s))
    ]);
    const closed=recent?.clientId===s.client_id&&recent.window.end===range.end?recent:null;
    const live=current?.clientId===s.client_id&&current.window.start===range.end?current:null;
    const rows=new Map<string,{offer:string;sku:string;date:string;quantity:number}>();
    for(const snap of [closed,live])for(const r of snap?.items??[]){
      if(r.direction!=='to')continue;
      const {offer,sku,date}=r,key=JSON.stringify([offer,sku,date]);
      const row=rows.get(key)??{offer,sku,date,quantity:0};
      row.quantity+=r.quantity;
      rows.set(key,row);
    }
    return {id:s.id,name:s.name,configured:!!s.sellerConfigured,recent:closed?.at,today:live?.window.end,rows:[...rows.values()]};
  }));
  return reply({shops,first,today,canSync});
}
