import {billingDays,type Entry,type Statement} from './order-finance.ts';

export type Shop={id:string;name:string;client_id:string;enabled:boolean};
export type Result={reports:Statement[];warnings:string[];at:number;failed:number};
type Day={entries:Entry[];at:number;warning?:string;rateLimited?:boolean};
const inflight=new Map<string,Promise<Day>>();
function daily(store:Shop,day:string,manual:boolean,cacheOnly:boolean){
  const key=JSON.stringify([store.id,store.client_id,day,cacheOnly]);
  let task=inflight.get(key);
  if(!task){
    task=(async()=>{
      const res=await fetch('/api/order-finance',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({storeId:store.id,day,manual,cacheOnly})});
      const data=await res.json() as Day & {error?:string};
      if(!res.ok)throw new Error(res.status===429?'已限流，稍后重试':data.error||'计费读取失败');
      return data as Day;
    })().finally(()=>inflight.delete(key));
    inflight.set(key,task);
  }
  return task;
}
export async function loadStatements(shops:Shop[],from:string,to:string,manual:boolean,signal:AbortSignal,
  progress:(done:number,total:number)=>void){
  const days=billingDays(from,to);
  const result:Result={reports:[],warnings:[],at:0,failed:0};
  let done=0;
  for(const shop of shops){
    const entries:Entry[]=[],issues:string[]=[];
    let at=0,cacheOnly=false;
    try{
      for(const day of days){
        signal.throwIfAborted();
        const part=await daily(shop,day,manual,cacheOnly);
        if(part.warning)issues.push(day+' '+part.warning);
        if(part.rateLimited)cacheOnly=true;
        for(const row of part.entries)entries.push(row);
        at=Math.max(at,part.at);
        progress(++done,shops.length*days.length);
      }
      result.reports.push({store:shop.name,storeId:shop.id,entries});
      result.at=Math.max(result.at,at);
      if(issues.length)result.warnings.push(shop.name+' · 部分日期沿用缓存 · '+issues.join('，'));
    }catch(error){
      signal.throwIfAborted();
      // Never raise a negative balance alarm for a partially read store.
      result.warnings.push(shop.name+' · '+days[done%days.length]+' · '+(error as Error).message+'（该店未计入）');
      result.failed++;
      done=(result.reports.length+result.failed)*days.length;
    }
  }
  return result;
}
