'use client';
import {useEffect,useState} from 'react';
import type {DriverNotice} from './ledger-driver';
import {RefreshCw,AlertCircle,ChevronDown,Square} from 'lucide-react';
import {MergeTabs} from './merge-tabs';

export const endpoint='/api/ledger-sync?ozon=1';
const modules=[['all','全部日报'],['seller','销售、计费与退货'],['ads','广告活动']];
type Run={kind:string;start:string;end:string;message:string;at:number};
type Job=Run&{ticket:string;running:boolean;percent:number;failed:boolean;failures?:Run[]};
export type Progress={clockConfigured?:boolean;clockConfig?:ClockConfig;standalone?:boolean;today:string;latest:string;seller?:string;ads?:string;published?:string;job?:Job};
export const stamp=(v?:number|string)=>v&&Number.isFinite(new Date(v).getTime())?
 new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'暂无';
const label=(key:string)=>modules.find(([id])=>id===key)?.[1]||key;

const guidance='按授权店铺同步，每批最多 31 天。未配置后台工作流时，请保持工作台打开。';

function diagnostic(message:string){
 const start=message.indexOf('{'),end=message.lastIndexOf('}');
 if(start<0||end<=start)return {summary:message};
 const raw=message.slice(start,end+1);
 try{JSON.parse(raw)}catch{return {summary:message}}
 // Keep the original JSON intact, including large numeric IDs, and retain the publication outcome.
 const before=message.slice(0,start).trimEnd(),after=message.slice(end+1);
 return {summary:(before+after).trim()||'同步异常',raw};
}

function FailureMessage({message}:{message:string}){
 const {summary,raw}=diagnostic(message);
 return <>{summary}{raw&&<details className="dc-raw">
  <summary>查看原始详情<ChevronDown size={12} aria-hidden="true"/></summary>
  <pre><code>{raw}</code></pre>
 </details>}</>;
}

export function LedgerSync({data,refresh,initialStart}:{data:Progress;refresh:()=>void;initialStart:string}){
 const [start,from]=useState(initialStart),[end,to]=useState(data.today),[kind,select]=useState('all');
 const [busy,lock]=useState(false),[error,note]=useState('');
 const job=data.job,running=!!job?.running;
 const [waitingAt,setWaitingAt]=useState<number>();
 const [notice,setNotice]=useState<DriverNotice>();
 useEffect(()=>{
  const receive=(event:Event)=>setNotice((event as CustomEvent<DriverNotice>).detail);
  window.addEventListener('ledger:driver',receive);
  return ()=>window.removeEventListener('ledger:driver',receive);
 },[]);
 const hint=running&&waitingAt===job?.at?'当前分片正在处理，请稍后再停止':
  running&&(!notice?.ticket||notice.ticket===job?.ticket)?notice?.message:'';
 async function submit(){
  if(busy)return;
  if(!running&&(!start||!end||end<start||end>data.today||Date.parse(end)-Date.parse(start)>30*86400000)){
   note('请选择不超过 31 天的有效日期范围');return;
  }
  if(!confirm(running?'停止本次云端任务？未发布的数据将丢弃。':start+' 至 '+end+' · 同步授权店铺的'+label(kind)+'？'))return;
  lock(true);note('');setWaitingAt(undefined);
  try{
   const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Sync-Action':'ozon'},
    signal:AbortSignal.timeout(15000),body:JSON.stringify(running?{kind:'cancel',ticket:job?.ticket}:{kind,start,end})});
   const result=await r.json() as {job?:Job;error?:string};
   if(!r.ok)throw Error(result.error||'提交失败');
   if(running&&result.job?.running&&result.job.ticket===job?.ticket){setWaitingAt(result.job.at);return}
   window.dispatchEvent(new Event('ledger:changed'));
  }catch(e){note(e instanceof Error?e.message:'提交失败')}finally{lock(false);refresh()}
 }
 const failures=job?.failures??(job?.failed?[job]:[]);
 const pct=job&&Number.isFinite(job.percent)?Math.max(0,Math.min(100,job.percent)):0;
 const message=job?.message||guidance;
 const count=running?message.match(/(\d+\/\d+)\s*$/):null;
 const status=count?message.slice(0,count.index).replace(/\s*·\s*$/,'').trimEnd():
  job?.failed&&failures.length?diagnostic(message).summary:message;
 return <section className="dc-card dc-sync" aria-label="云端日报同步">
   <div className="dc-line dc-heading"><h2>云端日报同步</h2>
    <span className="dc-state" data-running={running} data-error={job?.failed}>{running?'同步中':job?.failed?'上次未发布':data.published?'已发布':'待同步'}</span>
    <button type="button" className="dc-refresh" onClick={refresh}><RefreshCw size={14} aria-hidden="true"/>刷新状态</button>
   </div>
   <dl className="dc-stats">{[['最近发布 · 北京时间',stamp(data.published)],['销售、计费与退货截至',data.seller||'暂无'],['广告活动截至',data.ads||'暂无']].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
   <div className={running?'dc-run-panel':'dc-idle'}>
    {running&&job?<>
     <div className="dc-run-head">
      <div className="dc-run-scope"><strong>{label(job.kind)}</strong><span>{job.start} 至 {job.end}</span></div>
      <div className="dc-run-actions">
       <strong>{pct}%</strong>
       <button type="button" className="dc-action-stop" disabled={busy} onClick={submit}><Square size={12} aria-hidden="true"/>停止同步</button>
      </div>
     </div>
     <div className="dc-track" role="progressbar" aria-label="同步进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className="dc-fill" style={{width:pct+'%'}}/>
     </div>
    </>:<div className="dc-line dc-controls">
     <MergeTabs label="同步模块" items={modules} active={kind} onSelect={select}/>
     <label>开始<input type="date" value={start} max={end} onChange={e=>from(e.target.value)}/></label>
     <label>结束<input type="date" value={end} min={start} max={data.today} onChange={e=>to(e.target.value)}/></label>
     <button type="button" className="dc-action" disabled={busy} onClick={submit}>开始同步</button>
    </div>}
    <p role="status" className="dc-status"><span>{status}{hint&&<><br/><small>{hint}</small></>}</span> {count&&<span className="dc-count">{count[1]}</span>}</p>
   </div>
   {error&&<p role="alert">{error}</p>}
   {failures.length>0&&<details className="dc-history"><summary><AlertCircle size={14} aria-hidden="true"/>同步异常记录 · 最近 {failures.length} 次<ChevronDown size={14} aria-hidden="true"/></summary>
    <div className="wb-table-scroll"><table className="wb-table"><thead><tr><th scope="col">北京时间</th><th scope="col">模块</th><th scope="col">日期范围</th><th scope="col">异常</th></tr></thead>
     <tbody>{failures.map((v,i)=><tr key={v.at+'-'+i}>
      <td data-label="北京时间">{stamp(v.at)}</td><td data-label="模块">{label(v.kind)}</td>
      <td data-label="日期范围">{v.start} 至 {v.end}</td><td><FailureMessage message={v.message}/></td>
     </tr>)}</tbody>
    </table></div>
   </details>}
   <ClockPanel data={data} refresh={refresh}/>
 </section>;
}

type ClockConfig={enabled:boolean;kind:string;days:number};
function ClockPanel({data,refresh}:{data:Progress;refresh:()=>void}){
 const [pending,setPending]=useState(false),[token,setToken]=useState(''),[notice,setNotice]=useState('');
 const config=data.clockConfig;
 if(!config)return null;
 async function save(kind:string,next?:ClockConfig){
  if(pending)return;
  if(kind!=='clock-config'&&data.clockConfigured&&!confirm('旧密钥将立即失效，确认继续？'))return;
  setPending(true);setNotice('');
  if(!next)setToken('');
  try{
   const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Sync-Action':'ozon'},
    signal:AbortSignal.timeout(15000),body:JSON.stringify({kind,config:next})});
   const result=await res.json() as {error?:string;token?:string};
   if(!res.ok){setNotice(result.error||'保存失败');return}
   if(result.token)setToken(result.token);
   setNotice(next?'设置已保存':result.token?'新密钥仅显示一次，请立即复制':'后台密钥已停用');
  }catch{setNotice('未收到确认，请刷新状态。若未取得新密钥，请重新生成。')}
  finally{setPending(false);refresh()}
 }
 async function copy(){
  try{await navigator.clipboard.writeText(token);setNotice('已复制，请保存到 GitHub Actions Secrets')}
  catch{setNotice('请手动选中并复制密钥')}
 }
 return <details className="dc-history dc-clock" onToggle={e=>{if(!e.currentTarget.open){setToken('');setNotice('')}}}>
  <summary>后台自动同步（每小时）<ChevronDown size={14} aria-hidden="true"/></summary>
  <div className="dc-line">
   <span>密钥{data.clockConfigured?'已启用':'未配置'}</span>
   <label><input type="checkbox" role="switch" checked={config.enabled} disabled={pending}
    onChange={e=>save('clock-config',{...config,enabled:e.target.checked})}/>每小时自动同步（近 {config.days} 天）</label>
   <select aria-label="后台同步模块" disabled={pending} value={config.kind}
    onChange={e=>save('clock-config',{...config,kind:e.target.value})}>
    {modules.map(([id,title])=><option key={id} value={id}>{title}</option>)}
   </select>
  </div>
  <div className="dc-line">
   <button type="button" className="dc-refresh" disabled={pending} onClick={()=>save('clock-secret-rotate')}>{data.clockConfigured?'重置':'生成'}后台密钥</button>
   <button type="button" className="dc-refresh" disabled={pending||!data.clockConfigured} onClick={()=>save('clock-secret-revoke')}>停用密钥</button>
  </div>
  <p>在 GitHub 仓库 Actions Secrets 中，将站点根地址填入 SITES_URL，将密钥填入 LEDGER_CLOCK_TOKEN。每小时第 13 分钟触发，暂停后仍会推进已有任务。</p>
  {notice&&<p role="status">{notice}</p>}
  {token&&<div className="dc-line"><code translate="no">{token}</code>
   <button type="button" className="dc-refresh" onClick={copy}>复制密钥</button>
   <button type="button" className="dc-refresh" onClick={()=>{setToken('');setNotice('')}}>隐藏</button>
  </div>}
 </details>;
}
