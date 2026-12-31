'use client';
import {useState,useEffect,useRef} from 'react';
import {RefreshCw} from 'lucide-react';
import './live-ozon.css';
import {IssueFold} from './issue-fold';
import {refreshClusters} from '../lib/cluster-refresh';
import {SyncButton} from './sync-button';
import {watchLedger,type DriverNotice} from './ledger-driver';
const kinds:Record<string,string>={sales:'seller',finance:'seller',adReport:'ads',advertising:'ads',overview:'stock',clusters:'stock',alerts:'stock',plans:'stock',skuReport:'products',returnReport:'seller',returns:'seller',storage:'seller'};
const labels:Record<string,string>={seller:'销售、计费与退货',ads:'广告',all:'全部报表',stock:'库存与销量',products:'商品'};
type Job={ticket:string;retries?:number;retryAt?:number;kind:string;running:boolean;failed:boolean;percent:number;message:string;start:string;end:string;at:number};
const endpoint='/api/ledger-sync?ozon=1';
export function LiveOzon({tab,refresh,stores}:{tab:string;refresh:()=>void;stores?:Parameters<typeof refreshClusters>[0]}){
 const [revision,bump]=useState(0);
 useEffect(()=>{
  const change=()=>bump(n=>n+1);
  window.addEventListener('ledger:changed',change);
  return ()=>window.removeEventListener('ledger:changed',change);
 },[]);
 const [driver,setDriver]=useState('');
 const [connected,setConnected]=useState(false);
 const [step,setStep]=useState<{value:number;label:string}>();
 const [stockDone,setStockDone]=useState(false);
 const [job,set]=useState<Job>(),[busy,b]=useState(false),[message,note]=useState(''),[open,toggle]=useState(false);
 const [today,day]=useState(''),[start,a]=useState(''),[end,z]=useState(''),[kind,select]=useState(kinds[tab]);
 const current=useRef<Job|undefined>(undefined),latest=useRef(refresh);useEffect(()=>{latest.current=refresh},[refresh]);
 const [previousTab,setPreviousTab]=useState(tab);
 if(previousTab!==tab){setPreviousTab(tab);toggle(false);select(kinds[tab]);note('')}
 useEffect(()=>{
  let stopped=false;
  async function poll(){
   const r=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error();
   const data=await r.json() as {today:string;job?:Job;latest:string;configured:boolean};
   if(stopped)return false;
   setConnected(data.configured);day(data.today);a(old=>old||data.latest||data.today);z(old=>old||data.today);
   let waiting=false;
   if(data.job?.running){
    current.current=data.job;
    set(data.job);
    if((data.job.retryAt??0)>Date.now())return false;
    const step=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Sync-Action':'ozon'},
      body:JSON.stringify({kind:'advance',ticket:data.job.ticket}),signal:AbortSignal.timeout(95000)});
    if(!step.ok)throw Error();
    const result=await step.json() as {job:Job;busy?:boolean};
    if(stopped)return false;
    data.job=result.job;waiting=!!result.busy;
   }
   const prev=current.current,j=data.job;
   if(j&&!j.running&&!j.failed&&(prev?.running||prev&&prev.ticket!==j.ticket||!prev&&revision>0))latest.current();
   if(!j||!prev||j.at>=prev.at){current.current=j;set(j)}
   return waiting&&!!j?.running;
  }
  const stop=watchLedger(poll,()=>current.current,message=>{
   setDriver(message);
   window.dispatchEvent(new CustomEvent<DriverNotice>('ledger:driver',{detail:{ticket:current.current?.ticket,message}}));
  });
  return ()=>{stopped=true;stop()};
 },[revision]);
 async function submit(mode:string,s=start,e=end,confirmed=false){
  if(busy||job?.running){note('已有同步任务正在处理');return}
  const dated=['seller','ads','all'].includes(mode);
  if(dated&&(!s||!e||s>e||e>today)){note('请核对覆盖日期');return}
  if(dated&&!confirmed&&!confirm(s+' 至 '+e+' · 更新对应已授权店铺的'+labels[mode]+'云端日报？原账本保留，每批最多 31 天。'))return;
  b(true);note('');setStockDone(false);
  try{
   if(mode==='stock'){
    let receivedRecent=false;
    const errors=await refreshClusters(stores||[],async(id,part)=>{
     if(part==='stock'&&receivedRecent){
      // Show recent demand while slower warehouse requests are still running.
      receivedRecent=false;
      latest.current();
     }
     const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Sync-Action':'ozon'},
      body:JSON.stringify({kind:'stock',id,part}),signal:AbortSignal.timeout(180000)});
     const result=await r.json() as {error?:string;ok?:boolean};
     if(!r.ok)throw Error(result.error||'同步失败');
     if(part==='recent'&&result.ok)receivedRecent=true;
     return result;
    },(value,label)=>setStep({value,label}));
    latest.current();
    setStockDone(!errors.length);
    note(errors.length?'部分数据同步失败 · '+errors.join('，'):'库存与销量已更新');
    return;
   }
   const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Sync-Action':'ozon'},body:JSON.stringify({kind:mode,start:s,end:e})});
   const data=await r.json() as {error?:string;job?:Job};
   if(!r.ok||data.error)throw Error(data.error||'同步失败');
   if(data.job){current.current=data.job;set(data.job);window.dispatchEvent(new Event('ledger:changed'))}else{note(labels[mode]+'已更新');latest.current()}
   toggle(false)
  }catch(cause){const err=cause instanceof Error?cause:new Error(String(cause));note(err.message)}finally{b(false);setStep(undefined)}
 }
 useEffect(()=>{
  const startJob=(e:Event)=>{const x=(e as CustomEvent).detail;void submit(x.kind,x.start,x.end,true)};
  window.addEventListener('ozon:report',startJob);
  return ()=>window.removeEventListener('ozon:report',startJob)
 });
 if(!kinds[tab]||(tab==='sales'&&!connected))return null;
 const status=step?.label||message||(job?.running&&driver)||(job&&(job.running||job.kind===kinds[tab]||job.kind==='all')?[labels[job.kind],job.kind==='stock'?'':job.start+' 至 '+job.end,job.message].filter(Boolean).join(' '):'');
 const warning=status&&(!message&&job?.failed||/失败|不全|未配置|异常|无法|限流|保留原值/.test(status));
 const direct=['stock','products'].includes(kinds[tab]);
 return <div className="ozon-live">
 <SyncButton className="button primary" running={busy||!!job?.running} progress={step?step.value:job?.running&&Number.isFinite(job.percent)?Math.max(0,Math.min(1,(job.percent||0)/100)):undefined} success={kinds[tab]==='stock'?stockDone:!!job&&!job.failed&&!message} busyLabel="同步中" disabled={!today||(kinds[tab]==='stock'&&!stores)} aria-expanded={direct?undefined:open} onClick={()=>direct?submit(kinds[tab]):toggle(!open)}><RefreshCw size={16}/>{direct?'同步'+labels[kinds[tab]]:tab==='sales'?'同步结算报表':'按日期同步'}</SyncButton>
 {open&&<><select aria-label="覆盖模块" value={kind} onChange={e=>select(e.target.value)}>{['all','seller','ads'].map(k=><option key={k} value={k}>{labels[k]}</option>)}</select>
 <input type="date" aria-label="覆盖开始" value={start} max={end||today} onChange={e=>a(e.target.value)}/>至
 <input type="date" aria-label="覆盖结束" min={start} max={today} value={end} onChange={e=>z(e.target.value)}/>
 <button disabled={busy||job?.running} onClick={()=>submit(kind)}>同步到云端</button></>}
 {warning?<IssueFold dataIssue label="同步异常"><p>{status}</p></IssueFold>:<span role="status">{status}</span>}
 </div>
}
