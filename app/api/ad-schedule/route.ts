import {getStores,reply,failure} from '../../../lib/server';
import {accountIdentity} from '../../../lib/account-permissions-server';
import {canSchedule,changeSchedule,scheduleView} from '../../../lib/ad-schedule-server';
export async function POST(request:Request){
 try{
  const user=await accountIdentity(request);
  if(!await canSchedule(user))return reply({error:'无定时投放管理权限'},403);
  const body=await request.json() as Parameters<typeof changeSchedule>[1];
  const store=(await getStores()).find(s=>s.id===body.store);
  if(!store)throw Error('店铺不存在');
  return reply(body.action==='view'?await scheduleView(store):await changeSchedule(store,body,user));
 }catch(e){return failure(e);}
}
