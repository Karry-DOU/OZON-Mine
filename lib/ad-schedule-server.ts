import {configuredOwner} from './owner-policy';
import {getStores,readState,writeState,compareState,reportLease,type Store} from './server';
import {adsCredential,listCampaigns,switchAd} from './ads-server';
import {isWorkspaceOwner} from './account-permissions-server';
import {beijing,eligible,windowAt,pending,running,inactive,decision,timing,validateSelection,hour,type Ad,type Book,type Rule,type Campaign} from './ad-schedule';
import type {ChatGPTUser} from '../app/chatgpt-auth';

export async function canSchedule(user:ChatGPTUser){
 if(await isWorkspaceOwner(user))return true;
 const key='ad-clock-subject',subject=await readState<string>(key);
 if(subject!==null)return !!user.userId&&subject===user.userId;
 if(!user.userId||!configuredOwner(user.email))return false;
 const existing=await readState<string>('access-log-reader-subject');
 if(existing&&existing!==user.userId)return false;
 return await compareState(key,user.userId,null)||await readState<string>(key)===user.userId;
}
const key=(s:Store)=>'ad-clock-book:'+s.id;
export const clockStatus='ad-clock-status';
type StoredRule=Omit<Rule,'zone'>&{zone:Rule['zone']|'Europe/Moscow'};

// Normalize on read, persist on the next ordinary locked write. Never reset the
// execution stamps or mutate a book during a concurrent clock or dashboard read.
function toBeijing(r:StoredRule):Rule{
 if(r.zone!=='Europe/Moscow')return {...r,zone:r.zone};
 const slots=r.slots.map(slot=>{
  const shifted=slot.start+5,start=shifted%24;
  const duration=slot.end>slot.start?slot.end-slot.start:24-slot.start+slot.end;
  const end=start+duration;
  const days=slot.days.map(d=>shifted>=24?d%7+1:d).sort();
  // A legacy 00:00–24:00 becomes 05:00–05:00 the next day.
  return {days,start,end:end>24?end-24:end,...(duration===24?{fullDay:true as const}:{})};
 });
 return {...r,zone:beijing,slots};
}
export async function readBook(s:Store):Promise<Book>{
 const book=await readState<Omit<Book,'rules'>&{rules:StoredRule[]}>(key(s));
 return book?{...book,rules:book.rules.map(toBeijing)}:{version:'',rules:[],log:[]};
}
const message=(e:unknown)=>e instanceof Error&&/^(广告|Ozon|已限流|店铺|活动)/.test(e.message)?e.message.slice(0,130):'执行未确认，请检查平台状态';
type Lease=NonNullable<Awaited<ReturnType<typeof reportLease>>>;
async function locked<T>(s:Store,fn:(b:Book,l:Lease)=>Promise<T>){
 const lease=await reportLease(key(s));
 if(!lease)throw Error('定时任务处理中，请稍后刷新');
 try{return await fn(await readBook(s),lease);}finally{await lease.release();}
}
async function connection(s:Store,r?:Rule){
 const c=await adsCredential(s);
 if(!s.enabled||!c)throw Error('店铺停用或广告连接不可用，请核对平台状态');
 if(r&&(r.seller!==s.client_id||r.account!==c.client_id))throw Error('广告账号已变化，请重新设置规则');
 return c;
}
export async function scheduleView(s:Store){
 const [b,heartbeat,c]=await Promise.all([readBook(s),readState<{at:number}>(clockStatus),adsCredential(s)]);
 return {...b,heartbeat,rules:b.rules.map(({id,enabled,startAt,ads,zone,slots,seller,account})=>({
   id,enabled,startAt,ads,zone,slots,
   disconnected:!s.enabled||seller!==s.client_id||account!==c?.client_id
 }))};
}
export async function changeSchedule(s:Store,body:Record<string,unknown>,user:ChatGPTUser){
 return locked(s,async(b,l)=>{
  const {action,id}=body,r=b.rules.find(x=>x.id===id);
  if(action==='choices'){
   const c=await connection(s);
   const ads:Ad[]=await listCampaigns(c,'ads-choices',l.renew);
   const items=ads.filter(eligible).map(({title,state,id,payment,type})=>({title:title.slice(0,120),state,id,payment,type}));
   if(items.length<=1500)await writeState('ad-clock-options:'+s.id,{at:Date.now(),seller:s.client_id,account:c.client_id,items});
   return {ads:items,account:c.client_id,seller:s.client_id};
  }
  if(body.version!==b.version)throw Error('规则已变更，请刷新后重试');
  if(id&&!r)throw Error('规则已移除，请刷新');
  let affected=r?.ads??[],label='';
  if(action==='save'){
   if(r?.enabled)throw Error('请先暂停规则');
   const plan=timing(body as Parameters<typeof timing>[0] & Record<string,unknown>),c=await connection(s);
   if(body.seller!==s.client_id||body.account!==c.client_id)throw Error('店铺连接已变化，请刷新');
   const other=b.rules.filter(x=>x!==r).flatMap(x=>x.ads.map(a=>a.id));
   const cache=await readState<{at:number;seller:string;account:string;items:Ad[]}>('ad-clock-options:'+s.id);
   const available=cache&&cache.account===c.client_id&&cache.seller===s.client_id&&Date.now()-cache.at<300000?cache.items:await listCampaigns(c,'ads-choices',l.renew);
   affected=validateSelection(body.ids,available,other);
   if(affected.length+other.length>20)throw Error('每店最多管理 20 个定时活动');
   const next:Rule={...plan,id:r?.id??crypto.randomUUID(),ads:affected,enabled:false,account:c.client_id,seller:s.client_id,changedBy:user.userId};
   b.rules=[next,...b.rules.filter(x=>x!==r)];label='保存 · 未启用';
  }else if(!r)throw Error('请选择规则');
  else if(action==='enable'&&!r.enabled&&body.confirm===true){
   const last=await readState<{at:number}>(clockStatus);
   if(!last?.at||Date.now()-last.at>90*60000)throw Error('云端检查尚未就绪或已延迟，暂不能启用');
   const c=await connection(s,r);
   const fresh=await listCampaigns(c,'ads-choices',l.renew);
   validateSelection(r.ads.map(a=>a.id),fresh,[]);
   if(r.ads.some(a=>fresh.find(x=>x.id===a.id)?.title.slice(0,120)!==a.title))throw Error('活动名称已变更，请重新编辑确认');
   r.startAt=(Math.floor(Date.now()/hour)+1)*hour;r.enabled=true;r.changedBy=user.userId;r.ads.forEach(a=>delete a.last);label='启用规则';
  }else if(action==='pause'&&r.enabled){
   r.enabled=false;r.changedBy=user.userId;label='暂停规则';
  }else if(action==='delete'&&!r.enabled){
   b.rules=b.rules.filter(x=>x!==r);label='删除规则';
  }else throw Error('操作无效，请刷新');
  for(const a of affected)log(b,a,label,'操作人 '+user.email,false);
  b.version=crypto.randomUUID();await l.renew();await writeState(key(s),b);
  return scheduleView(s);
 });
}
function log(b:Book,a:Campaign,action:string,message:string,alert:boolean){
 b.log.unshift({at:Date.now(),id:a.id,name:a.title,action,message,alert});
 b.log.length=Math.min(b.log.length,100);
}
// Tick never accepts campaign IDs, desired state or time from the caller.
export async function dueStores(){
 const due:string[]=[];
 for(const s of await getStores())if((await readBook(s)).rules.some(r=>pending(r,Date.now()).length))due.push(s.id);
 return due;
}
export async function tick(s:Store){
 return locked(s,async(b,l)=>{
  const at=Date.now(),jobs=b.rules.flatMap(r=>pending(r,at).map(a=>({r,a,w:windowAt(r,at)}))).sort((x,y)=>Number(x.w.on)-Number(y.w.on));
  let failed=0,changed=0,done=0;
  if(!jobs.length)return {failed,changed,done};
  let list:Ad[]=[],readError='';
  try{list=await listCampaigns(await connection(s),'ads-clock',l.renew);}catch(e){readError=message(e);}
  for(const {r,a,w} of jobs){
   if(Math.floor(at/hour)!==Math.floor(Date.now()/hour))break;
   const label=w.on?'开启':'关闭';
   const old=a.last?.stamp===w.stamp?a.last:undefined;
   const result=async(ok:boolean,msg:string,uncertain=false)=>{
    a.last={stamp:w.stamp,ok,message:msg,attempt:at,uncertain};
    log(b,a,label,msg,!ok);await l.renew();await writeState(key(s),b);
    if(!ok)failed++;
    done++;
   };
   if(readError){await result(false,readError,old?.uncertain);continue;}
   let c;
   try{c=await connection(s,r);}catch(e){await result(false,message(e),old?.uncertain);continue;}
   const actual=list.find(x=>x.id===a.id);
   const step=decision(actual,w.on,old?.uncertain);
   if(step==='blocked'){await result(false,'活动不可操作 · '+(actual?.state||'未找到'),old?.uncertain);continue;}
   if(step==='matched'){await result(true,'平台状态已一致');continue;}
   if(step==='check'){await result(false,'开启未确认，本时段不再重发，请核对平台',true);continue;}
   // Record intent before sending. After a timeout only a fresh platform read may resolve it.
   a.last={stamp:w.stamp,ok:false,message:'待核实',attempt:at,uncertain:true};
   await l.renew();await writeState(key(s),b);
   if(windowAt(r,Date.now()).stamp!==w.stamp)break;
   let response;
   try{response=await switchAd(c,a.id,w.on);}
   catch(e){await result(false,message(e),true);continue;}
   if(String(response?.id)===a.id&&response?.state===(w.on?running:inactive)){
    changed++;await result(true,'已'+label);
   }else await result(false,'平台未确认，请核对活动状态',true);
  }
  return {failed,changed,done};
 });
}
