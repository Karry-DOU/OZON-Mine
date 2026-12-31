import {getStores,readState,writeState,removeState,reportLease,type Store} from './server';
import {catalog} from './ozon';
import {adWindow,parseDaily,parseSelectedPromotion,parseCpc,addMetrics,ratios,evaluateAd,adDefaults,type AdRules} from './ads-model';
import {dashboardData} from './dashboard-data';
import {AdReportError,reportIssue,selectAdSnapshot,failedReportRetry,type ReportIssue} from './ads-recovery';
import {readAllPromotionReport,allPromotionDailySpend} from './ads-all-report';
import {performanceCall,recordPriceReuse,OzonEndpointBusy,OzonRateLimitError} from './ozon-request-server';
import {performanceOperation,nextAdCheck} from './ads-request-policy';
type Credential={client_id:string;client_secret:string;seller_client_id:string};
const tokens=new Map<string,{token:string;until:number}>();
const pendingTokens=new Map<string,Promise<{token:string;until:number}>>();
export async function adsCredential(store:Store):Promise<Credential|null>{
 if(!store.performanceConfigured)return null;
 const {withShopKey}=await import('./shop-vault');
 return withShopKey(store.name,'performance',async(client_id,client_secret)=>({client_id,client_secret,seller_client_id:store.client_id}));
}
async function fingerprint(c:Credential){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(c)));return Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('');}
type ResponseData={id:string;list:Record<string,unknown>[];total:number;state:string;UUID:string};
async function request(path:string,credential:Credential,body?:unknown,format:'json'|'text'='json',source='ads-manual'):Promise<ResponseData|string>{
 const key=await fingerprint(credential);let auth=tokens.get(key);
 const call=(route:string,send:()=>Promise<Response>)=>{
  const op=performanceOperation(route);
  return performanceCall({clientId:credential.seller_client_id,source,endpoint:op.endpoint},op.mode,route,send);
 };
 if(!auth||auth.until<Date.now()){
  const issue=async()=>{
  const r=await call('/api/client/token',()=>fetch('https://api-performance.ozon.ru/api/client/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_id:credential.client_id,client_secret:credential.client_secret,grant_type:'client_credentials'}),signal:AbortSignal.timeout(20000),redirect:'manual'}).catch(()=>{throw new Error('广告授权网络超时，请稍后重试');}));
  if(!r.ok)throw new Error(`广告授权失败（HTTP ${r.status}），请核对 Performance Client ID 和 Client Secret`);
  const data=await r.json() as {access_token?:string;expires_in?:number};if(!data.access_token)throw new Error('广告授权响应缺少令牌');return {token:String(data.access_token),until:Date.now()+Math.min(Number(data.expires_in)||1800,1500)*1000};
  };
  if(!pendingTokens.has(key))pendingTokens.set(key,issue());
  try{auth=await pendingTokens.get(key)!;tokens.set(key,auth);}finally{pendingTokens.delete(key);}
 }
 const token=auth.token;
 const res=await call(path,()=>fetch('https://api-performance.ozon.ru'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(25000),redirect:'manual'}).catch(()=>{throw new Error('Ozon 广告接口网络超时，请稍后继续');}));
 if(!res.ok){if(res.status===401)tokens.delete(key);
 if(source==='ads-clock')throw new Error('广告接口 HTTP '+res.status+(res.status===403?' · 请检查广告管理权限':' · 请核对平台状态'));throw new Error(`Ozon 广告接口 HTTP ${res.status}：${res.status===429?'请求限流，请稍后继续':res.status===403?'无权限或广告类型不支持此报表':res.status===401?'授权过期，请重试':'读取失败，未将失败数据当作零'}`);}
 const text=await res.text();if(text.length>12000000)throw new Error('广告报表过大，请缩短统计周期');if(format==='text')return text;try{return JSON.parse(text);}catch{throw new Error('广告接口未返回 JSON 报表');}
}
export async function switchAd(c:Credential,id:string,on:boolean){
 if(!/^[1-9]\d{0,19}$/.test(id))throw Error('活动编号无效');
 const response=await request('/api/client/campaign/'+id+(on?'/activate':'/deactivate'),c,{},'json','ads-clock');
 return typeof response==='string'?undefined:response;
}
type Task={kind:'cpc'|'selected'|'all';ids?:string[]};
export type Job={fingerprint:string;window:ReturnType<typeof adWindow>;at:string;updatedAt:string;status:'running'|'complete'|'partial'|'error';error?:string;issues?:ReportIssue[];nextAttemptAt?:number;nextCheckAt?:number;checks?:number;transientAttempts?:number;campaigns:Awaited<ReturnType<typeof listCampaigns>>;daily:ReturnType<typeof parseDaily>;tasks:Task[];index:number;uuid?:string;products:(ReturnType<typeof parseSelectedPromotion>[number]|ReturnType<typeof parseCpc>[number])[];allPromotion:ReturnType<typeof import('./ads-model').parseAllPromotion>;allFormat?:'json'|'csv';allEmpty?:boolean;selectedComplete:boolean;allComplete:boolean;partialErrors:string[]};
type AdCooldown={fingerprint:string;retryAt:number;message:string};
export async function listCampaigns(c:Credential,source:string,renew:()=>Promise<void>){
 const result=[],seen=new Set<string>();for(let page=1;page<=50;page++){
  await renew();
  const data=await request(`/api/client/campaign?page=${page}&pageSize=1000`,c,undefined,'json',source);if(typeof data==='string'||!Array.isArray(data.list))throw new Error('广告活动列表格式已变化');
  for(const r of data.list){if(seen.has(String(r.id)))throw new Error('广告活动分页重复，未使用不完整数据');seen.add(String(r.id));result.push({id:String(r.id),title:String(r.title||'未命名活动'),state:String(r.state||''),type:String(r.advObjectType||''),payment:String(r.paymentType||r.PaymentType||''),autoStopped:r.autostopStatus==='AUTOSTOP_STATUS_STOPPED',autoCreated:r.isAutocreated===true,dailyBudget:Number(r.dailyBudget)/1000000,weeklyBudget:Number(r.weeklyBudget)/1000000});}
  if(data.list.length<1000||(Number(data.total)>0&&result.length>=Number(data.total)))return result;
 }throw new Error('广告活动超出分页上限');
}
export async function syncAds(store:Store,days:number,force=false,retryFailed=false,source=force?'ads-manual':'ads-poll',continuation=false){
 const c=await adsCredential(store);if(!c)throw new Error('请先配置该店铺的 Performance API');
 const fp=await fingerprint(c),window=adWindow(days),key='ads-job:'+store.id,cacheKey='ads:'+store.id+':'+days;
 const delayKey='ads-cooldown:'+store.id;
 const lease=await reportLease('ads:'+store.id);
 if(!lease){await recordPriceReuse(store.client_id,'performance:report-task',source);return {busy:true,nextCheckAt:nextAdCheck(1)};}
 const ask=async(path:string,body?:unknown,format:'json'|'text'='json')=>{await lease.renew();return request(path,c,body,format,source);};
 let job:Job|null=null;
 try{
  job=await readState<Job>(key);
  if(job?.fingerprint!==fp)job=null;
  const backoff=await readState<AdCooldown>(delayKey);
  if(backoff?.fingerprint===fp&&backoff.retryAt>Date.now()){
   await recordPriceReuse(store.client_id,'performance:report-task',source);
   return {waiting:true,rateLimited:true,retryAt:backoff.retryAt,stage:'已限流，稍后重试'};
  }
  if(backoff)await removeState(delayKey);
  if(retryFailed&&job?.window.days===days&&job.window.today===window.today){const resumed=failedReportRetry(job);if(resumed){job=resumed;await writeState(key,job);}}
  if(job?.status==='running'&&(job.window.days!==days||job.window.today!==window.today)){
   if(Date.now()-Date.parse(job.updatedAt)<1800000)throw new Error('该店铺另一统计周期的报表仍在生成，请切回原周期继续，或稍后重试');
   job=null;
  }
  const cached=await readState<Job>(cacheKey);
  if(job?.nextAttemptAt&&job.nextAttemptAt>Date.now())return {waiting:true,retryAt:job.nextAttemptAt,stage:'接口暂不可用，已安排稍后检查'};
  if(job?.status==='running'&&job.nextCheckAt&&job.nextCheckAt>Date.now()){
   await recordPriceReuse(store.client_id,'performance:/api/client/statistics/{report}',source);
   return {pending:true,nextCheckAt:job.nextCheckAt};
  }
  if(job?.status!=='running'){
   if(!force&&job?.status==='partial'&&job.window.days===days&&job.window.today===window.today&&Date.now()-Date.parse(job.updatedAt)<7200000)return {done:true,partial:true};
   if(cached?.fingerprint===fp&&cached.window.today===window.today&&Date.now()-Date.parse(cached.updatedAt)<(force&&!continuation?300000:7200000))return {done:true,cached:true};
   const campaigns=await listCampaigns(c,source,lease.renew),daily=parseDaily(await ask(`/api/client/statistics/daily/json?dateFrom=${window.previousFrom}&dateTo=${window.to}`));
   if(daily.some((r)=>r.date<window.previousFrom||r.date>window.to))throw new Error('日报返回了范围外日期');
   const used=new Set(daily.filter((r)=>r.date>=window.from).map((r)=>r.campaignId));
   const cpc=campaigns.filter(r=>r.payment==='CPC'&&r.type==='SKU'&&used.has(r.id)).map(r=>r.id),tasks:Task[]=[];
   for(let i=0;i<cpc.length;i+=10)tasks.push({kind:'cpc',ids:cpc.slice(i,i+10)});
   if(campaigns.some(r=>r.type==='SEARCH_PROMO'&&used.has(r.id)))tasks.push({kind:'selected'});
   if(campaigns.some(r=>r.type==='ALL_SKU_PROMO'&&used.has(r.id)))tasks.push({kind:'all'});
   job={fingerprint:fp,window,at:new Date().toISOString(),updatedAt:new Date().toISOString(),status:'running',campaigns,daily,tasks,index:0,products:[],allPromotion:[],selectedComplete:false,allComplete:false,partialErrors:[]};
   await writeState(key,job);return {pending:true,stage:'日报已取得，准备商品归因报表',tasks:tasks.length};
  }
  const task=job.tasks[job.index];
  if(!task){job.status=job.issues?.length||job.partialErrors.length?'partial':'complete';job.updatedAt=new Date().toISOString();delete job.error;if(job.status==='complete')await writeState(cacheKey,job);await writeState(key,job);return {done:true,partial:job.status==='partial'};}
  if(!job.uuid){
   let result:ResponseData|string;
   const {from,to}=job.window;
   if(task.kind==='cpc')result=await ask('/api/client/statistics/json',{campaigns:task.ids,dateFrom:from,dateTo:to,groupBy:'NO_GROUP_BY'});
   else if(task.kind==='selected')result=await ask('/api/client/statistic/products/generate/json',{from:from+'T00:00:00+03:00',to:to+'T23:59:59+03:00'});
   else result=await ask('/api/client/statistics/all_sku_promo/products/generate'+(job.allFormat==='csv'?'':'/json')+'?'+new URLSearchParams({'timeBounds.from':from+'T00:00:00+03:00','timeBounds.to':to+'T23:59:59+03:00'}));
   if(typeof result==="string"||!result.UUID||!/^[\w-]+$/.test(result.UUID))throw new Error('广告报告未返回有效任务 ID');job.uuid=result.UUID;job.checks=0;job.nextCheckAt=nextAdCheck(1);
  }else{
   const status=await ask('/api/client/statistics/'+job.uuid);
   if(typeof status==='string')throw new Error('广告任务状态无法识别，请稍后继续');
   delete job.nextCheckAt;
   if(status.state==='ERROR'){const issue=reportIssue(task,new AdReportError('GENERATION_FAILED','广告报告生成失败，可单独重试'));job.issues=[...(job.issues||[]),issue];job.partialErrors.push(issue.message);delete job.uuid;job.index++;}
   else if(status.state==='OK'){
    const raw=await ask('/api/client/statistics/report?UUID='+job.uuid,undefined,task.kind==='all'&&job.allFormat==='csv'?'text':'json');
    let verifyCsv=false;
    try{
    if(task.kind==='all'){
     const result=readAllPromotionReport(raw,job.allFormat||'json',job.window,allPromotionDailySpend(job.campaigns,job.daily,job.window));
     if(result.next==='csv'){job.allFormat='csv';verifyCsv=true;}
     else{job.allPromotion=result.rows;job.allEmpty=result.empty;job.allComplete=true;}
    }
    else{const products=task.kind==='selected'?parseSelectedPromotion(raw):parseCpc(raw,task.ids!);const goods=await catalog(store),map=new Map(goods.map((r)=>[r.sku,r]));
     job.products.push(...products.map((r)=>{const p=map.get(r.sku);return {...r,offer:p?.offer||r.offer||'',name:p?.name||r.name};}));if(task.kind==='selected')job.selectedComplete=true;
    }
    }catch(e){if(e instanceof OzonRateLimitError||e instanceof OzonEndpointBusy)throw e;const issue=reportIssue(task,e);job.issues=[...(job.issues||[]),issue];job.partialErrors.push(issue.message);}
    delete job.uuid;if(!verifyCsv)job.index++;
   }else if(['NOT_STARTED','IN_PROGRESS','PENDING'].includes(status.state)){job.checks=(job.checks??0)+1;job.nextCheckAt=nextAdCheck(job.checks);}
   else throw new Error('广告任务状态无法识别，请稍后继续');
  }
  job.updatedAt=new Date().toISOString();delete job.error;delete job.nextAttemptAt;job.transientAttempts=0;await writeState(key,job);return {pending:true,nextCheckAt:job.nextCheckAt,stage:job.tasks[job.index]?.kind==='all'&&job.allFormat==='csv'?'正在用 CSV 核实全商品推广报表':`商品报告 ${Math.min(job.index+1,job.tasks.length)}/${job.tasks.length}`,completed:job.index,total:job.tasks.length};
 }catch(e){
  if(e instanceof OzonRateLimitError){
   await writeState(delayKey,{fingerprint:fp,retryAt:e.retryAt,message:e.message});
   return {waiting:true,rateLimited:true,retryAt:e.retryAt,stage:'已限流，稍后重试'};
  }
  if(e instanceof OzonEndpointBusy)return {busy:true,nextCheckAt:nextAdCheck(1)};
  if(job?.status==='running'&&job.window.days===days&&job.window.today===window.today){await lease.renew();job.error=e instanceof Error?e.message:'广告同步失败';job.transientAttempts=(job.transientAttempts||0)+1;job.nextAttemptAt=Date.now()+Math.min(300000,30000*2**Math.min(job.transientAttempts-1,4));await writeState(key,job);}
  throw e;
 }finally{await lease.release();}
}
export async function adsData(days:number){
 const window=adWindow(days),stores=await getStores(),rules=await readState<AdRules>('ads-rules')||adDefaults,stock=(await dashboardData()).aggregatedRows;
 const campaigns=[],products=[],allPromotion=[],trend=[],connections=[];
 for(const store of stores){
  const c=await adsCredential(store),fp=c?await fingerprint(c):'',job=await readState<Job>('ads-job:'+store.id),cache=await readState<Job>('ads:'+store.id+':'+days);
  const backoff=await readState<AdCooldown>('ads-cooldown:'+store.id);
  const limited=backoff?.fingerprint===fp&&backoff.retryAt>Date.now()?backoff:null;
  const current=job?.fingerprint===fp&&job.window.days===days&&job.window.today===window.today?job:null;
  const saved=cache?.fingerprint===fp&&cache.window.today===window.today&&cache.status==='complete'&&!cache.partialErrors?.length&&!cache.error?cache:null;
  const {data,fallback}=selectAdSnapshot(current,saved),stale=!data||Date.now()-Date.parse(data.at)>86400000||!!data.error||fallback||!!limited;
  connections.push({id:store.id,name:store.name,enabled:store.enabled,configured:!!store.performanceConfigured,clientId:c?.client_id||'',at:data?.at||null,lastSuccessAt:cache?.fingerprint===fp?cache.updatedAt:null,status:current?.status||saved?.status||'empty',rateLimited:!!limited,error:limited?.message||current?.error||null,partialErrors:current?.partialErrors||[],issues:current?.issues||[],fallback,retryAt:limited?.retryAt||current?.nextAttemptAt||null,completed:current?.index||0,total:current?.tasks.length||0,stale});
  if(!store.enabled||!data)continue;
  const identity={storeId:store.id,store:store.name,stale,at:data.at};
  const ids=new Set(data.daily.filter((r)=>r.date>=window.from).map((r)=>r.campaignId));
  for(const id of ids){const campaign=data.campaigns.find(c=>c.id===id);const recent=data.daily.filter(r=>r.campaignId===id&&r.date>=window.from),previous=data.daily.filter(r=>r.campaignId===id&&r.date<window.from),metrics=addMetrics(recent);
   // Some daily reports omit carts. Only use the same campaign's CPC
   // product report for this window when its click total reconciles.
   if(metrics.carts==null&&campaign?.payment==='CPC'&&metrics.clicks!=null){
     const goods=addMetrics(data.products.filter(r=>'campaignId' in r&&r.campaignId===id&&r.payment==='CPC'));
     if(goods.clicks===metrics.clicks)metrics.carts=goods.carts;
   }
   const row={...identity,id:store.id+'|'+id,campaignId:id,title:campaign?.title||recent[0].title,payment:campaign?.payment||'未知',type:campaign?.type||'未知',state:campaign?.state||'',...metrics,previousSpend:addMetrics(previous).spend,attribution:campaign?.payment==='CPC',dailyBudget:campaign?.dailyBudget,weeklyBudget:campaign?.weeklyBudget};
   campaigns.push({...row,...ratios(row),flags:evaluateAd(row,rules)});
  }
  const groups=new Map<string,Job['products']>();for(const r of data.products){const key=JSON.stringify([r.offer?'offer':'sku',r.offer||r.sku,r.payment]);groups.set(key,[...(groups.get(key)||[]),r]);}
  for(const [key,parts] of groups){const r=parts[0],metrics=addMetrics(parts);if(metrics.spend===0&&metrics.orders===0)continue;const inventory=stock.find((s)=>s.storeId===store.id&&s.offer===r.offer);
   const skus=[...new Set<string>(parts.map(p=>p.sku||''))];
   const row={...identity,id:store.id+'|'+key,skus,offer:r.offer||'货号待匹配',mapped:!!r.offer,name:r.name,payment:r.payment,source:r.source,...metrics,attribution:true};
   products.push({...row,...ratios(row),stock:inventory?{available:inventory.available,coverage:inventory.coverage,stale:inventory.stale}:null,flags:evaluateAd(row,rules,inventory)});
  }
  if(data.allComplete){
   const metrics=data.allEmpty?{spend:allPromotionDailySpend(data.campaigns,data.daily,window),views:null,clicks:null,orders:null,revenue:null}:addMetrics(data.allPromotion);
   const row={...identity,id:store.id+'|all',title:'全商品推广',payment:'CPO',...metrics,attribution:!data.allEmpty,reportEmpty:!!data.allEmpty,source:data.allFormat==='csv'?'全商品推广 CSV':'全商品推广 JSON'};
   const flags=data.allEmpty&&!stale?[{code:'no-detail',label:'专用报表无明细',color:'gray',advice:'同周期全商品推广日报花费为 0 ₽，专用报表未返回明细；其他推广花费请查看活动日报或货号效果。'}]:evaluateAd(row,rules);
   allPromotion.push({...row,...ratios(row),flags});
  }
  for(const r of data.daily)trend.push({...identity,...r});
 }
 return {window,rules,connections,campaigns,products,allPromotion,trend,generatedAt:new Date().toISOString()};
}

export async function readCampaignDays(credential:Credential,day:string){
 return parseDaily(await request('/api/client/statistics/daily/json?dateFrom='+day+'&dateTo='+day,credential,undefined,'json','cloud-report'));
}
