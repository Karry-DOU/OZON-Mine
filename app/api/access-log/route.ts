import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {canReadAccessLog} from '../../../lib/access-log-reader-server';
import {queryVisits,VisitQueryError} from '../../../lib/visit-log-store';

export const dynamic='force-dynamic';

function respond(body:unknown,status=200){
  return Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}

export async function GET(request:Request){
  try{
    const user=await getChatGPTUser();
    if(!user)return respond({error:'请先登录'},401);
    if(!await canReadAccessLog(user))return respond({error:'无权查看访问记录'},403);
    if(!env.DB)return respond({error:'访问记录暂时无法读取'},503);
    const records=await queryVisits(env.DB,new URL(request.url).searchParams);
    return respond(records);
  }catch(error){
    if(error instanceof VisitQueryError)return respond({error:error.message},400);
    return respond({error:'访问记录暂时无法读取，请稍后重试'},503);
  }
}
