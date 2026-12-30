import {authorize,failure,reply,getStores} from '../../../lib/server';
import {dailySales,refreshDaily} from '../../../lib/daily-sales';
import {job,enqueue,today} from '../../../lib/report-jobs';
import {runPart} from '../../../lib/workbench-sync';
import {live} from '../../../lib/live-ozon';
import {isWorkspaceOwner} from '../../../lib/account-permissions-server';
import {ledger,ledgerSyncStatus,requestSync} from '../../../lib/sites-reports';
export async function GET(req:Request){
 try{const user=await authorize(req);
 if(new URL(req.url).searchParams.has('daily'))return await dailySales(await isWorkspaceOwner(user));
 if(new URL(req.url).searchParams.has('ozon')){
   if(!await isWorkspaceOwner(user))return reply({error:'仅限管理员'},403);
   return reply({job:await job(),today:today(),configured:(await ledgerSyncStatus()).configured,latest:(await ledger()).meta['/period-rule']?.latest});
 }
 return reply(await ledgerSyncStatus())}catch(e){return failure(e)}
}
export async function POST(req:Request){
 try{
   const user=await authorize(req);
   if(req.headers.get('x-sync-action')==='ozon'){
     if(req.headers.get('origin')!==new URL(req.url).origin||!await isWorkspaceOwner(user))return reply({error:'仅限管理员'},403);
     const body=await req.json() as Parameters<typeof enqueue>[0]&{id?:string;part:'recent'|'comparison'|'stock';manual?:boolean};
     if(body.kind==='daily'){
       const store=(await getStores()).find(s=>s.id===body.id&&s.enabled&&s.sellerConfigured);
       if(!store)return reply({error:'店铺已停用或未配置 Seller API'},400);
       return await refreshDaily({...store,requestSource:body.manual?'manual':'workbench'},body.part,body.manual===true);
     }
     if(body.kind==='stock' && body.part!==undefined){
       if(!body.id || !['recent','comparison','stock'].includes(body.part))return reply({error:'库存同步参数无效'},400);
       const store=(await getStores()).find(s=>s.id===body.id&&s.enabled&&s.sellerConfigured);
       if(!store)return reply({error:'店铺已停用或未配置 Seller API'},400);
       if(body.part==='stock')return await live({id:store.id,m:'stock'});
       return reply(await runPart({...store,requestSource:'manual'},body.part,true));
     }
     if(body.kind==='stock'||body.kind==='products'||body.kind==='prices'){
       const list=(await getStores()).filter(s=>s.sellerConfigured&&(!body.id||s.id===body.id));
       if(!list.length)return reply({error:'未配置 Seller API'},400);
       const errors=[];
       for(const s of list){
         const res=await live({id:s.id,m:body.kind});
         const data=await res.json() as {error?:string};
         if(data.error)errors.push(s.name+' '+data.error);
       }
       return reply({error:errors.join(' · ')});
     }
     return await enqueue(body);
   }
   if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('x-sync-action')!=='refresh')return reply({error:'来源校验失败'},403);
   if(!await isWorkspaceOwner(user))return reply({error:'仅限管理员'},403);
   await requestSync();
   return reply(await ledgerSyncStatus(),202);
 }catch(e){return failure(e)}
}
