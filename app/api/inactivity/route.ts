import {authorize,reply,failure,getStores,readState,writeState,acquire,removeState} from '../../../lib/server';
import {sales} from '../../../lib/ozon';
import {idleWindow,validateIdleRules} from '../../../lib/inactivity';
import {moscowDay} from '../../../lib/replenishment';

export async function POST(request:Request){
  let lock='';
  try{
    await authorize(request);const body=await request.json() as {action:string;id:string;rules:Parameters<typeof validateIdleRules>[0];offset:number;today:string;source:string};
    if(body.action==='rules'){const rules=validateIdleRules(body.rules);await writeState('idle-rules',rules);return reply({rules});}
    if(body.action!=='sync'||![0,30,60].includes(body.offset)||body.today!==moscowDay())throw new Error('同步日期或区间已改变，请刷新页面后重试');
    const store=(await getStores()).find(s=>s.enabled&&s.id===body.id);if(!store)throw new Error('店铺不存在或已停用');
    const key='idle:'+store.id+':'+body.offset,errorKey='idle-error:'+store.id+':'+body.offset;
    lock='workbench:'+store.id;
    if(!await acquire(lock,900000)){lock='';return reply({busy:true},202);}
    const window=idleWindow(body.offset,body.today);
    try{
      const result=await sales({...store,requestSource:body.source==='manual'?'idle-manual':'idle-poll'},window);
      await writeState(key,result);await removeState(errorKey);
      return reply({ok:true,at:result.at});
    }catch(e){await writeState(errorKey,{window,at:new Date().toISOString(),message:e instanceof Error?e.message:'同步失败'});throw e;}
  }catch(e){return failure(e);}finally{if(lock)await removeState('lock:'+lock);}
}
