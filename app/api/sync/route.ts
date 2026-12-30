import {authorize,reply,failure,getStores} from '../../../lib/server';
import {runPart,syncParts} from '../../../lib/workbench-sync';
import {OzonRateLimitError} from '../../../lib/ozon-request';
export async function POST(request:Request){
  try{
    await authorize(request);
    const body=await request.json() as {id:string;part:Parameters<typeof runPart>[1];force?:boolean};
    const store=(await getStores()).find(s=>s.id===body.id&&s.enabled);
    if(!store)throw new Error('店铺不存在或已停用');
    if(!syncParts.includes(body.part))throw new Error('同步类型无效');
    const result=await runPart({...store,requestSource:body.force===true?'manual':'poll'},body.part,body.force===true);
    return reply(result,'busy' in result||'cooldown' in result?202:200);
  }catch(e){
    if(e instanceof OzonRateLimitError&&!e.sent)return reply({cooldown:true,retryAt:e.retryAt},202);
    return failure(e);
  }
}
