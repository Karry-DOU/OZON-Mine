import {env} from 'cloudflare:workers';
import {authorize,failure,reply} from '../../../lib/server';
import {canReadAccessLog} from '../../../lib/access-log-reader-server';
import {isVisitModule} from '../../../lib/visit-log';
import {recordVisit} from '../../../lib/visit-log-store';

export async function POST(request:Request){
  try{
    const user=await authorize(request);
    if(request.headers.get('origin')!==new URL(request.url).origin)return reply({error:'请求来源无效'},403);
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return reply({error:'请求格式无效'},415);
    const body=await request.json() as {eventId?:unknown;module?:unknown}|null;
    if(!body||typeof body!=='object'||Object.keys(body).some(k=>k!=='module'&&k!=='eventId')||
        typeof body.eventId!=='string'||!isVisitModule(body.module)||body.module==='entry')
      return reply({error:'访问事件无效'},400);
    if(body.module==='access-records'&&!await canReadAccessLog(user))return reply({error:'无权访问'},403);
    if(!env.DB)return reply({error:'访问记录暂不可用'},503);
    await recordVisit(env.DB,{eventId:body.eventId,module:body.module,user});
    return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
  }catch(e){return failure(e);}
}
