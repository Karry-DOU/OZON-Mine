import {authorize,reply,failure,getStores,writeState,withOperationsLock} from '../../../lib/server';
import {canSchedule,readBook} from '../../../lib/ad-schedule-server';
import {adsData,syncAds} from '../../../lib/ads-server';
import {adRules,adWindow} from '../../../lib/ads-model';
export async function GET(request:Request){try{const user=await authorize(request);const manage=await canSchedule(user),scheduleAlerts:string[]=[];
 if(manage)for(const s of await getStores())if((await readBook(s)).rules.some(r=>r.enabled&&r.ads.some(a=>a.last&&!a.last.ok)))scheduleAlerts.push(s.id);
 return reply({...await adsData(Number(new URL(request.url).searchParams.get('days')||14)),canSchedule:manage,scheduleAlerts});}catch(e){return failure(e);}}
export async function POST(request:Request){try{
 await authorize(request);const body=await request.json() as {action:string;id:string;rules:Record<string,unknown>;days:number;force?:boolean;retryFailed?:boolean;source?:string;continuation?:boolean};
 if(body.action==='rules'){const rules=adRules(body.rules);await writeState('ads-rules',rules);return reply({ok:true});}
 const store=(await getStores()).find(s=>s.id===body.id);if(!store)throw new Error('店铺不存在');
 if(['connect','disconnect'].includes(body.action))return reply({error:'请在统一 API 配置中管理凭据'},409);
 if(body.action!=='sync'||!store.enabled)throw new Error('操作无效或店铺已停用');
 adWindow(body.days);return reply(await syncAds(store,body.days,body.force===true,body.retryFailed===true,body.source==='manual'||body.force===true?'ads-manual':'ads-poll',body.continuation===true));
 }catch(e){return failure(e);}}
