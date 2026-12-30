'use client';
import {TableSkeleton} from './table-skeleton';
import {SyncButton} from './sync-button';
import {useEffect,useRef,useState} from 'react';

type Row={day:string;endpoint:string;source:string;requests:number;repeated:number;rateLimited:number;reused:number;retries:number;blocked:number};
const sources:Record<string,string>={manual:'手动同步',poll:'半小时轮询',scheduled:'云端轮询',workbench:'运营工作台',submit:'改价提交','store-test':'测试店铺连接','returns-view':'查看退货','fbo-manual':'手动同步供货单','fbo-poll':'供货单轮询','idle-manual':'手动回查销量','idle-poll':'滞销回查',
  preview:'改价预览',confirm:'确认改价','confirm-check':'提交前核实','manual-check':'手动核实',
  'post-submit':'改价后核实','manual-result':'手动刷新结果',refresh:'刷新结果','ads-manual':'广告手动同步','ads-poll':'广告半小时轮询','ads-connect':'广告授权验证'};
export function PriceRequestStats({id}:{id:string}){
  const [rows,setRows]=useState<Row[]|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function load(){
    if(active.current)return;
    const control=new AbortController();
    active.current=control;setBusy(true);setError('');
    try{
      const response=await fetch('/api/prices?id='+encodeURIComponent(id)+'&stats=1',{signal:control.signal,cache:'no-store'});
      const data=await response.json() as {rows?:Row[];error?:string};
      if(!response.ok||!Array.isArray(data.rows))throw new Error(data.error||'读取失败');
      setRows(data.rows.sort((a,b)=>b.day.localeCompare(a.day)||b.requests-a.requests||a.endpoint.localeCompare(b.endpoint)));
    }catch(e){if(!control.signal.aborted)setError((e as Error).message);}
    finally{active.current=null;if(!control.signal.aborted)setBusy(false);}
  }
  function summary(source:Row[]){
    const n=source.reduce((sum,row)=>sum+row.requests,0);
    const percent=(key:'rateLimited'|'repeated')=>n?(source.reduce((sum,r)=>sum+r[key],0)*100/n).toFixed(2)+'%':'—';
    return n+' 次请求 · 限流 '+percent('rateLimited')+' · 重复 '+percent('repeated');
  }
  return <details className="operation-details request-stats" onToggle={e=>{if(e.currentTarget.open&&!rows&&!busy&&!error)void load();}}>
    <summary>请求统计 · 近 7 天</summary>
    <div className="stats-toolbar"><span>重复为 15 秒内相同的查询，429 为平台实际返回的限流次数。</span>
      <SyncButton type="button" className="text-button" running={busy} success={!error&&!!rows} busyLabel="读取中" onClick={()=>void load()}>刷新统计</SyncButton></div>
    {!!rows?.length&&<p>近 7 天　{summary(rows)}<br/>库存接口　{summary(rows.filter(r=>r.endpoint==='/v1/analytics/stocks'))}</p>}
    {error&&<p role="alert">{error}</p>}
    {busy&&!rows&&<TableSkeleton columns={9} rows={4} label="正在读取请求统计"/>}
    {rows&&(!rows.length?<p>暂无请求记录</p>:<div className="table-scroll"><table><thead><tr>
      {['日期（UTC）','接口','来源','请求','重复','429','复用','重试','冷却拦截'].map((s,i)=><th key={s} className={i===0||i>=3?'num':undefined}>{s}</th>)}
    </tr></thead><tbody>{rows.map(row=><tr key={JSON.stringify([row.day,row.endpoint,row.source])}>
      <td className="num">{row.day}</td><td>{row.endpoint}</td><td>{sources[row.source]??row.source}</td>
      {[row.requests,row.repeated,row.rateLimited,row.reused,row.retries,row.blocked].map((n,i)=><td key={i} className="num">{n??0}</td>)}
    </tr>)}</tbody></table></div>)}
  </details>;
}
