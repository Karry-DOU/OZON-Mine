import {safeField,syncReason} from './cloud-diagnostics';
import {env} from 'cloudflare:workers';
import {getStores,compareState,readState,reply,reportLease} from './server';
import {collectDay,transient} from './cloud-source';
import {OzonRateLimitError,OzonUnavailable} from './ozon-request';
import {today} from './report-jobs';
import {ledger} from './sites-reports';

const key='cloud-report:job',duration=90_000;
type Lease=NonNullable<Awaited<ReturnType<typeof reportLease>>>;
type Task={id:string;name:string;kind:'ads'|'seller';client:string};
type RequestRange={start:string;end:string;kind:string};
type SyncFailure=RequestRange&{at:number;message:string};
type Run=RequestRange&{retries?:number;retryAt?:number;returnReviewCount?:number;failures?:SyncFailure[];ticket:string;base:string;tasks:Task[];index:number;total:number;running:boolean;failed:boolean;message:string;at:number;percent:number};
const current=()=>readState<Run>(key);
function failures(r:Run|null){
 if(!r)return [];
 const {start,end,kind,at,message}=r;
 const prior=r.failures??[];
 return r.failed?[{start,end,kind,at,message},...prior].slice(0,10):prior;
}
function visible(r:Run|null){
 if(!r)return null;
 const {ticket,kind,start,end,running,failed,message,at,percent}=r;
 return {index:r.index,total:r.total,ticket,kind,start,end,running,failed,message,at,percent,retries:r.retries??0,retryAt:r.retryAt,failures:failures(r)};
}
export async function status(){return visible(await current())}
const valid=(d:string)=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export async function begin({kind,start,end}:RequestRange){
 if(!['seller','ads','all'].includes(kind)||!valid(start)||!valid(end)||end<start||end>today())return reply({error:'请核对同步日期'},400);
 const days=1+(Date.parse(end)-Date.parse(start))/86400000;
 if(days>31)return reply({error:'每批最多 31 天，请分段同步'},400);
 const before=await current();
 if(before?.running)return reply({error:'已有云端任务正在处理'},409);
 const tasks:Task[]=[];
 for(const s of await getStores()){
  if(!s.enabled)continue;
  for(const mode of ['seller','ads'] as const){
   if((kind===mode||kind==='all')&&(mode==='seller'?s.sellerConfigured:s.performanceConfigured))
    tasks.push({kind:mode,id:s.id,name:s.name,client:s.client_id});
  }
 }
 if(!tasks.length)return reply({error:'没有已启用并配置对应 API 的店铺'},400);
 const {id:base}=await ledger();
 if(!base)return reply({error:'请先导入并启用精简母版'},409);
 const run:Run={failures:failures(before),ticket:crypto.randomUUID(),base,kind,start,end,tasks,index:0,retries:0,total:days*tasks.length,
  running:true,failed:false,at:Date.now(),percent:0,message:'云端任务已创建'};
 return await compareState(key,run,before)?reply({job:visible(run)},202):reply({error:'请刷新同步状态'},409);
}
const db=()=>env.DB!;
const stage=(run:Run)=>'cloud-stage:'+run.ticket+':';
export const prefix=(base:string)=>'cloud-day:'+base+':';
export const stamp=(base:string)=>'cloud-published:'+base;
type Published={at:string;first?:string;seller?:string;ads?:string};
// Pin the first live namespace, including #26 partitions. Later workbook
// replacements can change the legacy pointer without hiding the API history.
export const anchor='cloud-anchor:v2';
export async function cloudBase(id:string){return (await readState<string>(anchor))??id}
export async function published(id:string){return readState<Published>(stamp(await cloudBase(id)))}
const guard='EXISTS(SELECT 1 FROM monitor_state WHERE key=? AND value=?)';
async function publish(run:Run,next:Run,lease:Lease){
 const base=await cloudBase(run.base);
 const from=stage(run),to=prefix(base),now=new Date().toISOString();
 const mark:Published={...await published(run.base),at:now};
 if(!mark.first||mark.first>run.start)mark.first=run.start;
 for(const t of run.tasks)if((mark[t.kind]||'')<run.end)mark[t.kind]=run.end;
 // The count, base and CAS guards are checked inside the same D1 transaction.
 await lease.renew();
 const check=guard+' AND '+guard+' AND '+guard+' AND (SELECT count(*) FROM monitor_state WHERE key>=? AND key<?)=?';
 const args=[key,JSON.stringify(run),lease.key,lease.value,'ledger:v1:active',run.base,from,from+'~',run.total];
 const result=await db().batch([
  db().prepare('INSERT OR REPLACE INTO monitor_state SELECT ? || substr(key,?),value,? FROM monitor_state WHERE key>=? AND key<? AND '+check)
   .bind(to,from.length+1,now,from,from+'~',...args),
  db().prepare('INSERT OR REPLACE INTO monitor_state SELECT ?,?,? WHERE '+check).bind(stamp(base),JSON.stringify(mark),now,...args),
  db().prepare('UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND '+check).bind(JSON.stringify(next),now,key,...args),
  db().prepare('INSERT OR IGNORE INTO monitor_state SELECT ?,?,? WHERE '+guard).bind(anchor,JSON.stringify(base),now,key,JSON.stringify(next)),
  db().prepare('DELETE FROM monitor_state WHERE key>=? AND key<? AND '+guard).bind(from,from+'~',key,JSON.stringify(next))
 ]);
 if(!result[2].meta.changes)throw Error('账本版本变化或分片缺失');
}
// A busy cancellation may revoke an abandoned lease. Fence cleanup by the exact
// job version so a delayed request cannot delete a later ticket's lock or data.
async function stop(run:Run,message:string,lease?:Lease){
 const failed={...run,running:false,failed:true,retryAt:undefined,at:Date.now(),message:message+'，本批未发布'};
 const value=JSON.stringify(failed),from=stage(run);
 const updates=[
  db().prepare('UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND value=?'+(lease?' AND '+guard:''))
   .bind(value,new Date(failed.at).toISOString(),key,JSON.stringify(run),...(lease?[lease.key,lease.value]:[])),
  db().prepare('DELETE FROM monitor_state WHERE key>=? AND key<? AND '+guard).bind(from,from+'~',key,value)
 ];
 if(!lease)updates.push(db().prepare('DELETE FROM monitor_state WHERE key=? AND '+guard).bind('lock:'+key,key,value));
 await db().batch(updates);
}
export async function advance(ticket:string,cancel=false){
 const lease=await reportLease(key,duration);
 if(!lease){
  const run=await current();
  if(cancel&&run?.running&&ticket===run.ticket&&Date.now()-run.at>duration){
   await stop(run,'已取消');
   return reply({job:await status()});
  }
  return reply({job:visible(run),busy:true});
 }
 try{
  const run=await current();
  if(!run?.running||ticket!==run.ticket)return reply({job:visible(run)});
  if(cancel){
   await stop(run,'已取消',lease);
   return reply({job:await status()});
  }
  if(run.retryAt&&Date.now()<run.retryAt)return reply({job:visible(run)});
  const task=run.tasks[run.index%run.tasks.length];
  const day=new Date(Date.parse(run.start)+86400000*Math.floor(run.index/run.tasks.length)).toISOString().slice(0,10);
  const label=day+' · '+safeField(task.name)+' · ';
  let collecting=false;
  try{
   const stores=await getStores();
   const s=stores.find(v=>v.enabled&&v.id===task.id&&v.name===task.name&&v.client_id===task.client&&
    (task.kind==='seller'?v.sellerConfigured:v.performanceConfigured));
   if(!s)throw Error('店铺授权发生变化');
   collecting=true;
   const data=await collectDay({...s,requestSource:'cloud-report'},day,task.kind,run.ticket,()=>lease.renew());
   collecting=false;
   const value=JSON.stringify(data);
   if(new TextEncoder().encode(value).length>1800000)throw Error('单日数据过大');
   await lease.renew();
   const part=stage(run)+day+':'+task.kind+':'+encodeURIComponent(s.id);
   // A Worker returning after forced cancellation or lease takeover must not recreate staging.
   const staged=await db().prepare('INSERT OR REPLACE INTO monitor_state SELECT ?,?,? WHERE '+guard+' AND '+guard)
    .bind(part,value,new Date().toISOString(),key,JSON.stringify(run),lease.key,lease.value).run();
   if(!staged.meta.changes)return reply({job:await status()});
   await lease.renew();
   const index=run.index+1,running=index<run.total;
   const scope=[...new Set(run.tasks.map(t=>t.kind==='seller'?'销售、计费和退货':'广告'))].join('、');
   const returnReviewCount=(run.returnReviewCount??0)+(data.returnReviews?.length??0);
   const progress=running?label+index+'/'+run.total:scope+'已更新 · '+new Set(run.tasks.map(t=>t.id)).size+' 家店铺';
   const next={...run,index,running,retries:0,retryAt:undefined,returnReviewCount,at:Date.now(),percent:Math.floor(index*100/run.total),
     message:progress+(returnReviewCount?' · '+returnReviewCount+' 条退货记录待核实，未计入统计':'')};
   if(!running)await publish(run,next,lease);
   else await compareState(key,next,run,lease);
  }catch(e){
   if(Date.now()>Number(lease.value))return reply({job:await status(),busy:true});
   if(collecting&&transient(e)&&(run.retries??0)<2){
    const retries=(run.retries??0)+1,at=Date.now();
    const retryAt=e instanceof OzonRateLimitError||e instanceof OzonUnavailable?e.retryAt:undefined;
    const wait=retryAt&&retryAt>at?'，等待接口恢复':'';
    const message=label+'网络或限流波动，正在第 '+retries+' 次重试'+wait+' · '+run.index+'/'+run.total;
    await compareState(key,{...run,retries,retryAt,at,message},run,lease);
   }else await stop(run,label+syncReason(e),lease);
  }
  return reply({job:await status()});
 }finally{await lease.release()}
}
