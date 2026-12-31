'use client';
import {useState} from 'react';
import {RefreshCw,AlertCircle} from 'lucide-react';
import {MergeTabs} from './merge-tabs';

export const endpoint='/api/ledger-sync?ozon=1';
const modules=[['all','全部日报'],['seller','销售、计费与退货'],['ads','广告活动']];
type Run={kind:string;start:string;end:string;message:string;at:number};
type Job=Run&{ticket:string;running:boolean;percent:number;failed:boolean;failures?:Run[]};
export type Progress={standalone?:boolean;today:string;latest:string;seller?:string;ads?:string;published?:string;job?:Job};
export const stamp=(v?:number|string)=>v&&Number.isFinite(new Date(v).getTime())?
 new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'暂无';
const label=(key:string)=>modules.find(([id])=>id===key)?.[1]||key;

export function LedgerSync({data,refresh,initialStart}:{data:Progress;refresh:()=>void;initialStart:string}){
 const [start,from]=useState(initialStart),[end,to]=useState(data.today),[kind,select]=useState('all');
 const [busy,lock]=useState(false),[error,note]=useState('');
 const job=data.job,running=!!job?.running;
 async function submit(){
  if(busy)return;
  if(!running&&(!start||!end||end<start||end>data.today||Date.parse(end)-Date.parse(start)>30*86400000)){
   note('请选择不超过 31 天的有效日期范围');return;
  }
  if(!confirm(running?'停止本次云端任务？未发布的数据将丢弃。':start+' 至 '+end+' · 同步授权店铺的'+label(kind)+'？'))return;
  lock(true);note('');
  try{
   const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Sync-Action':'ozon'},
    body:JSON.stringify(running?{kind:'cancel',ticket:job?.ticket}:{kind,start,end})});
   const result=await r.json() as {job?:Job;error?:string};
   if(!r.ok)throw Error(result.error||'提交失败');
   if(running&&result.job?.running)note('当前分片正在处理，请稍后再停止');
   window.dispatchEvent(new Event('ledger:changed'));
  }catch(e){note(e instanceof Error?e.message:'提交失败')}finally{lock(false);refresh()}
 }
 const failures=job?.failures??(job?.failed?[job]:[]);
 return <section className="dc-card" aria-label="云端日报同步">
   <div className="dc-line"><h2>云端日报同步</h2>
    <span className="dc-state" data-error={job?.failed}>{running?'同步中 '+job?.percent+'%':job?.failed?'上次未发布':data.published?'已发布':'待同步'}</span>
    <button type="button" className="dc-refresh" onClick={refresh}><RefreshCw size={14}/>刷新状态</button>
   </div>
   <dl className="dc-stats">{[['最近发布 · 北京时间',stamp(data.published)],['销售、计费与退货截至',data.seller||'暂无'],['广告活动截至',data.ads||'暂无']].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
   <div className="dc-line">
    {running?<strong>{label(job!.kind)} · {job?.start} 至 {job?.end}</strong>:<>
     <MergeTabs label="同步模块" items={modules} active={kind} onSelect={select}/>
     <label>开始<input type="date" value={start} max={end} onChange={e=>from(e.target.value)}/></label>
     <label>结束<input type="date" value={end} min={start} max={data.today} onChange={e=>to(e.target.value)}/></label>
    </>}
    <button className="dc-action" disabled={busy} onClick={submit}>{running?'停止同步':'开始同步'}</button>
   </div>
   {running&&<progress max={100} value={job?.percent} aria-label="同步进度"/>}
   <p role="status">{job?.message||'按授权店铺同步，每批最多 31 天。任务运行期间请保持工作台打开。'}</p>
   {error&&<p role="alert">{error}</p>}
   {failures.length>0&&<details className="dc-history"><summary><AlertCircle size={14}/>同步异常记录 · 最近 {failures.length} 次</summary>
    <div className="wb-table-scroll"><table className="wb-table"><thead><tr><th>北京时间</th><th>模块</th><th>日期范围</th><th>异常</th></tr></thead>
    <tbody>{failures.map((v,i)=><tr key={i}><td>{stamp(v.at)}</td><td>{label(v.kind)}</td><td>{v.start} 至 {v.end}</td><td>{v.message}</td></tr>)}</tbody></table></div>
   </details>}
 </section>;
}
