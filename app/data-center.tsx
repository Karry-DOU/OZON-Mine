'use client';
import {useEffect,useLayoutEffect,useState} from 'react';
import {Archive} from 'lucide-react';
import {PanelSkeleton,TableSkeleton} from './table-skeleton';
import {LedgerSync,endpoint,stamp,type Progress} from './ledger-sync';
import {LiteLedger} from './lite-ledger';
import './data-center.css';

type ArchiveView={generated?:string;latest?:string;versions:number[];version?:number;stores?:number;products?:number;
 periods?:{start:string;end:string;orders?:number;units?:number;sales?:number}[]};
async function read<T>(url:string,signal:AbortSignal):Promise<T>{
 const r=await fetch(url,{signal,cache:'no-store'});
 if(!r.ok)throw Object.assign(Error(r.status===403?'仅管理员可维护日报和精简母版':'数据读取失败，请重试'),{status:r.status});
 return r.json();
}

function ArchivePanel(){
 const [archive,set]=useState<ArchiveView|null>(),[version,choose]=useState(''),[error,note]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  void read<ArchiveView|null>(endpoint+'&archive=1'+(version?'&version='+encodeURIComponent(version):''),controller.signal)
   .then(value=>{if(!controller.signal.aborted){set(value);note('')}})
   .catch(()=>{if(!controller.signal.aborted)note('归档不可用，请稍后核对版本')});
  return ()=>controller.abort();
 },[version]);
 if(!archive)return error?<p role="alert">{error}</p>:null;
 const ready=String(archive.version)===version;
 return <details className="dc-card dc-archive"><summary><Archive size={16}/>历史归档 · 只读<span>{archive.versions.length} 个版本</span></summary>
   <p>旧母版生成于 {stamp(archive.generated)}，数据截至 {archive.latest||'未知'}。共 {archive.stores??'—'} 家店铺、{archive.products??'—'} 条产品记录。</p>
   <label>核对版本<select value={version} onChange={e=>{note('');choose(e.target.value)}}>
    <option value="">选择归档版本</option>{archive.versions.map(v=><option key={v} value={v}>#{v}</option>)}
   </select></label>
   {error?<p role="alert">{error}</p>:version&&!ready?<TableSkeleton rows={3} columns={4} label="正在读取历史版本"/>:
    ready&&<div className="wb-table-scroll"><table className="wb-table"><thead><tr><th>业务周</th><th>订单数</th><th>件数</th><th>销售额 · RUB</th></tr></thead>
     <tbody>{archive.periods?.map(p=><tr key={p.start}><td>{p.start} 至 {p.end}</td><td>{p.orders??'—'}</td><td>{p.units??'—'}</td><td>{p.sales??'—'}</td></tr>)}</tbody></table></div>}
 </details>;
}

export function DataCenter(){
 const [data,set]=useState<Progress>(),[error,note]=useState(''),[rev,bump]=useState(0);
 useLayoutEffect(()=>{
  const root=document.documentElement,previous=root.dataset.theme;
  try{if(localStorage.getItem('kroom:theme')==='dark')root.dataset.theme='dark'}catch{}
  return ()=>{root.dataset.theme=previous||'light'};
 },[]);
 useEffect(()=>{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>;
  async function load(){
   try{
    const progress=await read<Progress>(endpoint,AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]));
    if(controller.signal.aborted)return;
    set(progress);note('');
    timer=setTimeout(load,progress.job?.running?2400:60000);
   }catch(e){
    if(controller.signal.aborted)return;
    if(e instanceof Error&&'status' in e&&(e.status===401||e.status===403)){
     note(e.message);set(undefined);return;
    }
    note('状态读取失败，正在自动重连');
    timer=setTimeout(load,4000);
   }
  }
  const changed=()=>bump(n=>n+1);
  window.addEventListener('ledger:changed',changed);
  void load();
  return ()=>{controller.abort();clearTimeout(timer);window.removeEventListener('ledger:changed',changed)};
 },[rev]);
 const refresh=()=>bump(n=>n+1);
 const start=data&&data.latest<=data.today&&Date.parse(data.today)-Date.parse(data.latest)<=30*86400000?data.latest:data?.today;
 return <div className="data-center">
  {error&&<div role="alert">{error} <button className="text-button" onClick={refresh}>重新读取</button></div>}
  {data&&start?<>
   <LedgerSync data={data} initialStart={start} refresh={refresh}/>
   <LiteLedger start={start} end={data.today} published={data.published}/>
   {data.standalone&&<ArchivePanel/>}
  </>:!error&&<PanelSkeleton cards={2} lines={5} label="正在读取数据中心"/>}
 </div>;
}
