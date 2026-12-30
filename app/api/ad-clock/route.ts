import {env} from 'cloudflare:workers';
import {getStores,reply,readState,writeState} from '../../../lib/server';
import {clockStatus,dueStores,tick} from '../../../lib/ad-schedule-server';
export async function POST(request:Request){
 const db=(env as unknown as {DB:D1Database}).DB;
 const now=new Date().toISOString();
 if(new URL(request.url).searchParams.get('issue')==='1'){
  await db.prepare("INSERT INTO ad_clock_ticket(scope,ticket,expires) VALUES('clock',lower(hex(randomblob(32))),?) ON CONFLICT(scope) DO UPDATE SET ticket=excluded.ticket,expires=excluded.expires WHERE ad_clock_ticket.expires<=?")
    .bind(new Date(Date.now()+900000).toISOString(),now).run();
  return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 }
 const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!token||!await db.prepare("SELECT 1 FROM ad_clock_ticket WHERE scope='clock' AND ticket=? AND expires>?").bind(token,now).first())return reply({error:'未获授权'},403);
 const body=await request.json() as Record<string,unknown>;
 if(body.action==='status')return reply({last:await readState(clockStatus)});
 if(body.action==='check'){
  const ids=await dueStores(),last={at:Date.now(),due:ids.length};
  await writeState(clockStatus,last);return reply({ids,last});
 }
 if(body.action==='tick'){
  const s=(await getStores()).find(x=>x.id===body.id);
  if(s)try{return reply(await tick(s));}catch{return reply({error:'本店执行未完成，请检查定时投放日志'},503);}
 }
 return reply({error:'无效请求'},400);
}
