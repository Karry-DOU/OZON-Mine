import {copyClosedSupplies,acquire,readState,writeState,removeState,pageStates,pruneState,countStates,type Store} from './server';
import {ozon} from './ozon';
import {fetchClusterDirectory,type DirectorySnapshot} from './cluster-directory';
import {supplyPage,supplyBundle,type SupplyOrder,type SupplyItem} from './fbo-supplies';
import {publishPlanSupplyRun} from './plan-status-server';

export type SyncedOrder=SupplyOrder&{items: Record<string,SupplyItem[]>};
type Live={run:string;at:string;count:number;schema?:number};
type Job={run:string;cursor:string;seen:string[];page:SupplyOrder[];next:string;position:number;count:number;items:Record<string,SupplyItem[]>;supplyIndex:number;verified?:[string,string][];verifiedAt?:number};
const base=(s:Store)=>'fbo-orders:'+s.client_id+':';
const prefix=(store:Store,run:string)=>base(store)+run+':';
const keyId=(id:string)=>id.padStart(24,'0');
export async function fboView(store:Store,before:string){
  if(before&&!/^\d{1,24}$/.test(before))throw Error('供货单分页参数无效');
  const live=await readState<Live>('fbo-live:'+store.client_id);
  const records=live?await pageStates<SyncedOrder>(prefix(store,live.run),before?keyId(before):'',16):[];
  return {at:live?.at??null,total:live?.count??0,orders:records.slice(0,15),next:records.length>15?records[14].id:''};
}
export async function fboSyncStep(store:Store,force:boolean){
  const lock='fbo:'+store.client_id;
  if(!await acquire(lock))return {pending:true};
  const jobKey='fbo-job-v2:'+store.client_id,liveKey='fbo-live:'+store.client_id;
  try{
    const live=await readState<Live>(liveKey),saved=await readState<Job>(jobKey);
    // A completed pointer is authoritative even if cleanup was interrupted.
    let job=saved?.run===live?.run?null:saved;
    if(!job&&live?.schema===2&&Date.now()-Date.parse(live.at)<(force?300000:7200000))return {pending:false};
    const request=<T,>(path:string,body:object)=>ozon<T>(store,path,body);
    if(!job){
      const directoryKey='fbo-clusters:'+store.client_id;
      const directory=await readState<DirectorySnapshot>(directoryKey);
      if(!directory||Date.now()-directory.at>=86400000){
        // The directory and the supply list have independent API permissions.
        const entries=await fetchClusterDirectory(request).catch(()=>null);
        if(entries)await writeState(directoryKey,{at:Date.now(),entries});
      }
      job={run:new Date().toISOString(),cursor:'',seen:[],page:[],next:'',position:0,count:0,items:{},supplyIndex:0};
    }
    if(!job.page.length){
      // Preserve historical terminal orders for the plan status join. Only
      // unresolved IDs need fresh details and bundles.
      const destination=prefix(store,job.run);
      const page=await supplyPage(request,job.cursor,live?.schema===2?
        ids=>copyClosedSupplies(prefix(store,live.run),destination,ids.map(keyId)):undefined);
      if(page.next&&job.seen.includes(page.next)){await removeState(jobKey);throw Error('供货列表分页循环，请重新同步');}
      job.page=page.orders;job.next=page.next;
      if(page.next)job.seen.push(page.next);
    }
    // Keep edge requests short. The cursor and partially read order survive a closed browser.
    const order=job.page[job.position];
    if(order){
      const dest=prefix(store,job.run)+keyId(order.id);
      if(!await readState(dest)){
        // Seed this run from the same shop's validated catalog.
        // Each bundle still supplies its own quantities and pagination.
        if(!job.verifiedAt||Date.now()-job.verifiedAt>=7200000){
          const catalog=await readState<import('./inventory-types').Catalog>('catalog:'+store.id);
          job.verifiedAt=Date.now();job.verified=[];
          if(catalog?.clientId===store.client_id&&Date.now()-catalog.at<86400000){
            for(const p of catalog.items)if(p.sku&&p.offer)job.verified!.push([String(p.sku),p.offer]);
          }
        }
        const verified=new Map(job.verified);
        let budget=3;
        while(job.supplyIndex<order.supplies.length&&budget-->0){
          const supply=order.supplies[job.supplyIndex++];
          if(supply.bundle)job.items[supply.id]=await supplyBundle(request,supply.bundle,verified);
        }
        job.verified=[...verified].slice(-5000);
        if(job.supplyIndex<order.supplies.length){await writeState(jobKey,job);return {pending:true,count:job.count};}
        await writeState(dest,{...order,items:job.items} satisfies SyncedOrder);
      }
      job.items={};job.supplyIndex=0;job.position++;
    }
    if(job.position>=job.page.length){
      if(!job.next){
        const count=await countStates(prefix(store,job.run));
        await publishPlanSupplyRun(store,{run:job.run,at:new Date().toISOString(),count,schema:2});
        await removeState(jobKey);await pruneState(base(store),job.run);
        return {pending:false,count};
      }
      job.cursor=job.next;job.page=[];job.position=0;
    }
    if(order)job.count++;
    await writeState(jobKey,job);return {pending:true,count:job.count};
  }finally{await removeState('lock:'+lock);}
}
