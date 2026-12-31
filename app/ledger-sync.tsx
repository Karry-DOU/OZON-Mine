'use client';
import {LiteLedger} from './lite-ledger';
import {ChevronRight,RefreshCw,X} from 'lucide-react';
import {useState,useEffect,useRef} from 'react';

type Progress={standalone?:boolean;today:string;latest:string;published?:string;job?:{message:string;ticket:string;running:boolean;percent:number;failed:boolean}};
const endpoint='/api/ledger-sync?ozon=1';

export function LedgerSync({generatedAt}:{generatedAt?:string;reload:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [data,set]=useState<Progress>(),[error,note]=useState(''),[open,toggle]=useState(false);
 const [start,from]=useState(''),[end,to]=useState(''),[kind,select]=useState('all');
 const [busy,lock]=useState(false);
 useEffect(()=>{
  if(!open)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>;
  async function check(){
   try{
    const r=await fetch(endpoint,{cache:'no-store'});
    if(stopped)return;
    if(!r.ok){note(r.status===403?'仅管理员可同步报表':'无法读取同步进度');return}
    const p:Progress=await r.json();
    if(stopped)return;
    set(p);from(old=>old||p.latest);to(old=>old||p.today);
   }catch{if(!stopped)note('无法读取同步进度')}
   if(!stopped)timer=setTimeout(check,3500)
  }
  void check();return ()=>{stopped=true;clearTimeout(timer)}
 },[open]);
 async function submit(cancel=false){
  if(!data||busy)return;
  if(!confirm(cancel?'停止本次云端任务？未发布的数据将丢弃。':start+' 至 '+end+' · 更新对应授权店铺的云端日报？'))return;
  lock(true);note('');
  try{
   const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Sync-Action':'ozon'},
    body:JSON.stringify(cancel?{kind:'cancel',ticket:data.job?.ticket}:{kind,start,end})});
   const result=await r.json() as {job?:Progress['job'];error?:string};
   if(!r.ok)throw Error(result.error||'提交失败');
   set({...data,job:result.job});
   if(cancel&&result.job?.running)note('当前分片正在处理，请稍后再停止');
   window.dispatchEvent(new Event('ledger:changed'));
  }catch(e){note(e instanceof Error?e.message:'提交失败')}finally{lock(false)}
 }
 const running=data?.job?.running;
 return <>
  <button className="ledger-trigger" type="button" aria-haspopup="dialog" onClick={()=>{note('');toggle(true);dialog.current?.showModal()}}>
   <RefreshCw size={16}/><span className="ledger-copy"><b>账本同步</b><small>云端日报</small></span><ChevronRight size={15}/>
  </button>
  <dialog className="ledger-dialog" ref={dialog} onClose={()=>toggle(false)} aria-labelledby="ledger-title">
   <div className="ledger-body">
    <header><h2 id="ledger-title">同步云端日报</h2><button aria-label="关闭" onClick={()=>dialog.current?.close()}><X size={18}/></button></header>
    <p>按授权店铺分批读取 Ozon，每批最多 31 天。请保持工作台打开，关闭后下次进入会继续。历史账本独立保留。</p>
    {data?.standalone?<p>已启用精简母版，旧母版同步已停用。</p>:generatedAt&&<p>原账本生成于 {generatedAt}</p>}
    {data?.published&&<p>最近发布于 {new Date(data.published).toLocaleString('zh-CN')}</p>}
    {data&&!running&&<div style={{display:'grid',gap:10}}>
     <select aria-label="同步模块" value={kind} onChange={e=>select(e.target.value)}>
      <option value="all">全部日报</option><option value="seller">销售、计费与退货</option><option value="ads">广告活动</option>
     </select>
     <label>开始日期 <input type="date" value={start} max={end} onChange={e=>from(e.target.value)}/></label>
     <label>结束日期 <input type="date" value={end} min={start} max={data.today} onChange={e=>to(e.target.value)}/></label>
    </div>}
    <p role="status" data-warning={!!error||data?.job?.failed}>{error||data?.job?.message||(data?'准备就绪':'正在读取进度…')}</p>
    {running&&<progress max={100} value={data.job?.percent}/>}
    <button className="ledger-action" disabled={!data||busy} onClick={()=>submit(!!running)}>{running?'停止同步':'开始同步'}</button>
    {data&&!running&&<LiteLedger start={start} end={end}/>}
   </div>
  </dialog>
 </>;
}
