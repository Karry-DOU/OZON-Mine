import {authorize,failure,reply} from '../../../lib/server';
import {job,enqueue,today} from '../../../lib/report-jobs';
import {ledger} from '../../../lib/sites-reports';
import {getStores} from '../../../lib/server';
import {live} from '../../../lib/live-ozon';
import {isWorkspaceOwner} from '../../../lib/account-permissions-server';
import {pendingSync,requestSync} from '../../../lib/sites-reports';
export async function GET(req:Request){
 try{const user=await authorize(req);
 if(new URL(req.url).searchParams.has('ozon')){
   if(!await isWorkspaceOwner(user))return reply({error:'仅限管理员'},403);
   return reply({job:await job(),today:today(),latest:(await ledger()).meta['/period-rule'].latest});
 }
 return reply({pending:await pendingSync()})}catch(e){return failure(e)}
}
export async function POST(req:Request){
 try{
   const user=await authorize(req);
   if(req.headers.get('x-sync-action')==='ozon'){
     if(req.headers.get('origin')!==new URL(req.url).origin||!await isWorkspaceOwner(user))return reply({error:'仅限管理员'},403);
     const body=await req.json() as any;
     if(body.kind==='stock'||body.kind==='products'||body.kind==='prices'){
       const list=(await getStores()).filter(s=>s.sellerConfigured&&(!body.id||s.id===body.id));
       if(!list.length)return reply({error:'未配置 Seller API'},400);
       const errors=[];
       for(const s of list){
         const res=await live({id:s.id,m:body.kind});
         const data=await res.json() as any;
         if(data.error)errors.push(s.name+' '+data.error);
       }
       return reply({error:errors.join(' · ')});
     }
     return await enqueue(body);
   }
   if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('x-sync-action')!=='refresh')return reply({error:'来源校验失败'},403);
   if(!await isWorkspaceOwner(user))return reply({error:'仅限管理员'},403);
   return reply({pending:await requestSync()},202);
 }catch(e){return failure(e)}
}
