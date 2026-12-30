import {env} from 'cloudflare:workers';
import {getStores,reply,readState} from '../../../lib/server';
import {runPart,syncParts} from '../../../lib/workbench-sync';
import {adviceKey} from '../../../lib/workbench-sync';
import {reportingPeriod} from '../../../lib/operating-day';
import {syncPriceCycle} from '../../../lib/pricing-server';
const scope='workbench.read-sync';
export async function POST(request:Request){
  const db=(env as unknown as {DB:D1Database}).DB;
  const url=new URL(request.url);
  // Only the site's owner-side database tool can retrieve this short-lived, sync-only grant.
  // Issuance exposes neither the grant nor store information and maintains exactly one row.
  if(url.searchParams.get('issue')==='1'){
    const now=new Date().toISOString();
    await db.prepare(`INSERT INTO workbench_sync_ticket(scope,ticket,expires) VALUES(?,lower(hex(randomblob(32))),?)
      ON CONFLICT(scope) DO UPDATE SET ticket=excluded.ticket,expires=excluded.expires WHERE workbench_sync_ticket.expires<=?`)
      .bind(scope,new Date(Date.now()+20*60000).toISOString(),now).run();
    return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
  }
  const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!token||!await db.prepare('SELECT 1 FROM workbench_sync_ticket WHERE scope=? AND ticket=? AND expires>?')
     .bind(scope,token,new Date().toISOString()).first())return reply({error:'未获授权'},403);
  const stores=(await getStores()).filter(s=>s.enabled);
  const body=await request.json() as Record<string,unknown>;
  if(body.action==='list')return reply({ids:stores.map(s=>s.id)});
  if(body.action==='status')return reply({stores:await Promise.all(stores.map(async store=>{
    const day=reportingPeriod(new Date(),store.timezone).day;
    const [report,health,price]=await Promise.all([readState<import('../../../lib/inventory-types').Advice>(adviceKey(store,day)),readState<import('../../../lib/inventory-types').Health>('health:'+store.id),readState<{at:string;siteAt?:string|null;promoAt?:string|null}>('price-snapshot:'+store.client_id)]);
    return {id:store.id,day,generatedAt:report?.at??null,adviceCount:report?.rows.length??0,lastSuccessAt:health?.lastSuccessAt??null,priceSuccessAt:price?.siteAt===null?null:price?.at??null,promoSuccessAt:price?.promoAt??price?.at??null,failed:Object.keys(health??{}).filter(k=>k.endsWith('Error'))};
  }))});

  const store=stores.find(s=>s.id===body.id);
  if(!store)return reply({error:'店铺不存在'},404);
  if(body.action==='prices'){
    try{return reply(await syncPriceCycle(store,'scheduled',body.continuation===true));}catch{return reply({error:'价格同步失败，已记录'},502);}
  }
  if(body.action!=='sync')return reply({error:'未知操作'},400);
  const failed:string[]=[],busy:string[]=[];
  for(const part of syncParts){
    try{const result=await runPart({...store,requestSource:'scheduled'},part);if(result.busy)busy.push(part);if(result.cooldown)failed.push(part);}catch{failed.push(part);}
  }
  return reply({ok:!failed.length&&!busy.length,failed,busy});
}
