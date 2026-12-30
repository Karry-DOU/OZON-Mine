import {env} from 'cloudflare:workers';
import {reply,readState,writeState} from '../../../lib/server';
import {prepareDaily} from '../../../lib/daily-price-server';
import {scheduledPriceEngine} from '../../../lib/price-update-server';
import {priceClockStatus,duePricePlans,scheduledPlan} from '../../../lib/price-clock-server';

export async function POST(request:Request){
 const db=(env as unknown as {DB:D1Database}).DB;
 const now=new Date().toISOString();
 if(new URL(request.url).searchParams.get('issue')==='1'){
  await db.prepare("INSERT INTO price_clock_ticket(scope,ticket,expires) VALUES('clock',lower(hex(randomblob(32))),?) ON CONFLICT(scope) DO UPDATE SET ticket=excluded.ticket,expires=excluded.expires WHERE price_clock_ticket.expires<=?")
   .bind(new Date(Date.now()+900000).toISOString(),now).run();
  return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 }
 const token=(request.headers.get('X-Price-Clock-Ticket')??request.headers.get('Authorization'))?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!token||!await db.prepare("SELECT 1 FROM price_clock_ticket WHERE scope='clock' AND ticket=? AND expires>?").bind(token,now).first())return reply({error:'未获授权'},403);
 const body=await request.json() as Record<string,unknown>;
 if(body.action==='status')return reply({last:await readState(priceClockStatus),outstanding:(await duePricePlans()).length});
 if(body.action==='check'){
  const ids=await duePricePlans(),last={at:Date.now(),due:ids.length};
  await writeState(priceClockStatus,last);return reply({ids,last});
 }
 if(body.action!=='tick'||typeof body.id!=='string')return reply({error:'无效请求'},400);
 // Only a due, owner-confirmed plan can be run. The clock supplies no price, store, identity or time.
 let old=await scheduledPlan(body.id);
 if(!old)return reply({error:'计划不存在或未到时间'},404);
 if(old.status!=='scheduled'&&old.status!=='running')return reply({status:old.status});
 const engine=scheduledPriceEngine(old.owner);
 try{
  if(old.daily){
   const result=await prepareDaily(old);
   if(result.wait!==undefined)return reply({status:'preparing',wait:result.wait});
   old=result.child!;
  }
  const plan=old.status==='running'?await engine.refresh(old.id,old.owner,undefined,{source:'scheduled-check'}):
    await engine.runScheduled(old.id,old.owner);
  return reply({status:plan.status,skipped:plan.items.filter(i=>i.state==='skipped').length,failed:plan.items.filter(r=>r.state==='failed'||(r.state==='skipped'&&!!r.retryAt)).length,
    pending:plan.items.filter(r=>['pending','sending','expired'].includes(r.state)).length,
    synced:plan.items.filter(r=>r.state==='success').length});
 }catch{return reply({error:'请查看定时改价记录，禁止重发'},409);}
}
