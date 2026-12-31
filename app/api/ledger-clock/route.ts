import {advance,begin,status} from '../../../lib/cloud-ledger';
import {clockAuthorized,clockConfig} from '../../../lib/ledger-clock';
import {today} from '../../../lib/report-jobs';
import {reply} from '../../../lib/server';

function summary(run:Awaited<ReturnType<typeof status>>){
 if(!run)return null;
 const {running,percent,index,total,retryAt,failed,kind,start,end}=run;
 // Diagnostics and tickets are only for the administrator's session.
 const message=running?(retryAt&&retryAt>Date.now()?'等待重试':'同步中'):failed?'未发布':'已完成';
 return {running,percent,index,total,retryAt:retryAt??null,failed,kind,start,end,message};
}
export async function POST(req:Request){
 try{
  if(!await clockAuthorized(req))return reply({error:'未获授权'},403);
  const body=await req.json().catch(()=>null) as {action?:unknown}|null;
  const action=body?.action;
  const run=await status(),job=summary(run);
  if(action==='status'){
   const {enabled:autoEnabled}=await clockConfig();
   return reply({autoEnabled,running:!!job?.running,percent:job?.percent??0,index:job?.index??0,
    total:job?.total??0,retryAt:job?.retryAt??null,message:job?.message??'暂无任务'});
  }
  if(action==='ensure'){
   if(run?.running)return reply({started:false,running:true,job});
   const {enabled,kind,days}=await clockConfig();
   if(!enabled)return reply({started:false,running:false,skipped:'disabled'});
   const end=today(),start=new Date(Date.parse(end)-(days-1)*86400000).toISOString().slice(0,10);
   const result=await begin({kind,start,end});
   const latest=summary(await status());
   if(!result.ok&&!latest?.running)return reply({error:'任务未创建'},result.status);
   return reply({started:result.ok,running:!!latest?.running,job:latest});
  }
  if(action==='tick'){
   if(!run?.running)return reply({running:false,job});
   const waitMs=(run.retryAt??0)-Date.now();
   if(waitMs>0)return reply({running:true,waitMs,job});
   const result=await advance(run.ticket,false);
   const data=await result.json() as {busy?:boolean;job:Awaited<ReturnType<typeof status>>};
   return reply({running:!!data.job?.running,busy:!!data.busy,job:summary(data.job)});
  }
  return reply({error:'无效动作'},400);
 }catch{return reply({error:'后台任务暂时不可用'},503)}
}
