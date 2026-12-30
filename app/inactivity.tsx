'use client';
import {tableValue} from './table-value';
import {TableSkeleton} from './table-skeleton';
import type {DashboardData,InventoryRow} from '../lib/inventory-types';
import {IssueFold} from "./issue-fold";
import {SyncButton} from './sync-button';
import {FilterSelect} from './filter-select';
import {SkuCategoryFilter, useSkuCategories} from './sku-category-context';
import {LiquidButton, MetricGlass} from './liquid-controls';
import {clusterLabel} from '../lib/cluster-label';
import {useEffect,useEffectEvent,useRef,useState} from 'react';
import {idleDefaults,type IdleRules} from '../lib/inactivity';
import type {ViewScope} from '../lib/scope';
import {shiftDay} from '../lib/replenishment';

const levels:Record<string,{label:string;color:string}>={critical:{label:'严重滞销',color:'red'},warning:{label:'滞销预警',color:'amber'},watch:{label:'观察中',color:'blue'},unknown:{label:'待核实',color:'gray'}};
const number=(v:number|null)=>v==null?'—':v.toLocaleString('zh-CN');
export function InactivityPanel({data,scope,onRefresh,onDetail}:{data:DashboardData|null;scope:ViewScope;onRefresh:()=>Promise<unknown>;onDetail:(row:InventoryRow)=>void}){
  const categories=useSkuCategories();
  const [category,setCategory]=useState('');
  const [store,setStore]=useState('all'),[cluster,setCluster]=useState('all'),[search,setSearch]=useState(''),[level,setLevel]=useState('all'),[minDays,setMinDays]=useState(1),[page,setPage]=useState(1);
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[draft,setDraft]=useState<IdleRules>(idleDefaults);
  const syncing=useRef(false),started=useRef(''),live=useRef(true);
  const [priorScope,setPriorScope]=useState(scope);
  if(priorScope!==scope){setPriorScope(scope);setCluster('all')}
  const rules=data?.inactivity?.rules||idleDefaults;
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const today=data?.inactivity.today;
  const syncToday=useEffectEvent(()=>syncHistory(false));
  useEffect(()=>{
    if(!today||started.current===today)return;
    started.current=today;
    void syncToday();
  },[today]);
  const filters=JSON.stringify([scope,store,cluster,search,level,minDays,category]);
  const [prior,setPrior]=useState(filters);
  if(prior!==filters){setPrior(filters);setPage(1)}
  const [fraction,setFraction]=useState<number>(),[done,setDone]=useState(false);
  async function syncHistory(force:boolean){
    if(syncing.current||!data)return;syncing.current=true;setBusy(true);setDone(false);setFraction(undefined);setError('');setMessage('');
    let succeeded=0;const failures:string[]=[];
    try{
      const configured=new Set(data.stores.filter((s)=>s.keyConfigured).map((s)=>s.id));
      if(!configured.size||store!=='all'&&!configured.has(store)){setMessage('请先在店铺 API 配置中保存 Seller 凭据，历史数据仍可查看。');return}
      const tasks=(data.inactivity?.tasks||[]).filter((t)=>configured.has(t.storeId)&&(store==='all'||t.storeId===store)&&(force||t.needsSync));
      for(const [index,task] of tasks.entries()){
        setFraction(tasks.length>1?index/tasks.length:undefined);
        if(!live.current||(!force&&document.hidden))break;
        setProgress(`${task.store} · 回查第 ${task.offset+1}–${task.offset+30} 天`);
        try{const res=await fetch('/api/inactivity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'sync',id:task.storeId,offset:task.offset,today:data?.inactivity.today,source:force?'manual':'poll'})});const result=await res.json() as {busy?:boolean;error?:string};if(!res.ok||result.busy)throw new Error(result.error||'另一个同步正在进行，请稍后刷新');succeeded++;}
        catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));failures.push(`${task.store}（${task.offset+1}–${task.offset+30} 天）：${e.message}`);}
        await onRefresh();
      }
      if(live.current){setDone(tasks.length>0&&succeeded===tasks.length);setMessage(tasks.length?`历史检查完成：${succeeded}/${tasks.length} 个区间成功。`:'最近 90 天的历史覆盖已更新。');setError(failures.join('；'));}
    }finally{syncing.current=false;if(live.current){setBusy(false);setProgress('');}}
  }
  const candidates=((scope==='store'?data?.aggregatedRows:data?.rows)||[]).filter((r)=>r.hasStock&&(r.available===null||r.available>0)&&((r.inactivity?.days??0)>0||r.inactivity?.level==='unknown'));
  const clusters=[...new Set<string>(candidates.filter((r)=>store==='all'||r.storeId===store).map((r)=>r.cluster))].sort();
  const base=candidates.filter((r)=>(store==='all'||r.storeId===store)&&categories.matches(category,r.storeId,r.offer,r.sku)&&(scope==='store'||cluster==='all'||r.cluster===cluster)&&[r.offer,r.name,r.store].some(v=>String(v).toLowerCase().includes(search.toLowerCase())));
  const filtered=base.filter((r)=>(level==='all'||r.inactivity.level===level)&&(r.inactivity.days===null?minDays===1:(r.inactivity.days??0)>=minDays)).sort((a,b)=>{
    const order=['critical','warning','watch','unknown'];return order.indexOf(a.inactivity.level)-order.indexOf(b.inactivity.level)||(b.inactivity.days??-1)-(a.inactivity.days??-1)||(b.available||0)-(a.available||0);
  });
  const alerts=filtered.filter((r)=>['critical','warning'].includes(r.inactivity.level));
  const known=filtered.filter((r)=>r.inactivity.level!=='unknown');
  const pageCount=Math.max(1,Math.ceil(filtered.length/20)),currentPage=Math.min(page,pageCount);
  async function saveRules(){setSaving(true);setError('');try{const res=await fetch('/api/inactivity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'rules',rules:draft})});const result=await res.json() as {busy?:boolean;error?:string};if(!res.ok)throw new Error(result.error);await onRefresh();setEditing(false);setMessage('滞销预警阈值已保存。');}catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}finally{setSaving(false);}}
  function exportCsv(){const safe=(v:unknown)=>{let s=String(v??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};const csv=[['统计口径','近期日销','日销窗口天数','店铺','集群','货号','商品名称','分类','可售库存','连续无销量天数','天数口径','最近查到的销售日','统计截至','预警','停售','库存同步时间','说明'],...filtered.map((r)=>[scope==='store'?'不分集群':'分集群',r.inactivity.recentDaily,data?.settings.days,r.store,clusterLabel(r.cluster),r.offer,r.name,categories.label(r.storeId,r.offer,r.sku),r.available,r.inactivity.days,r.inactivity.lowerBound?'至少（历史覆盖有限）':'精确连续天数',r.inactivity.lastSale,r.inactivity.through,levels[r.inactivity.level]?.label,r.stop?.stopped?'是':'否',r.stockAt,r.inactivity.reason])].map(row=>row.map(safe).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Ozon-'+(scope==='store'?'整店':'集群')+'滞销预警-'+data?.inactivity.today+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
  return <div className="idle-page"><section className="filterbar work-filter-surface"><label><span>店铺</span><FilterSelect aria-label="滞销店铺筛选" value={store} onValueChange={nextValue=>{setStore(nextValue);setCluster('all');}}><option value="all">全部店铺</option>{data?.stores.filter((s)=>s.enabled).map((s)=><option key={s.id} value={s.id}>{s.name}</option>)}</FilterSelect></label>{scope==='cluster'&&<label><span>集群</span><FilterSelect aria-label="滞销集群筛选" value={cluster} onValueChange={nextValue=>setCluster(nextValue)}><option value="all">全部集群</option>{clusters.map(c=><option key={c} value={c}>{clusterLabel(c)}</option>)}</FilterSelect></label>}<LiquidButton className="button" onClick={()=>{setDraft({...rules});setEditing(!editing);}}>预警设置 · {rules.warning} / {rules.critical} 天</LiquidButton><SyncButton className="button primary" running={busy} success={done} progress={fraction} busyLabel="回查中…" onClick={()=>syncHistory(true)}>更新 90 天销量</SyncButton></section>
    {editing&&<section className="panel idle-settings"><h2>滞销预警阈值</h2><div className="ops-toolbar"><label>预警天数<input aria-label="滞销预警天数" type="number" min="1" max="89" value={draft.warning} onChange={e=>setDraft({...draft,warning:Number(e.target.value)})}/></label><label>严重预警天数<input aria-label="严重滞销天数" type="number" min={draft.warning+1} max="90" value={draft.critical} onChange={e=>setDraft({...draft,critical:Number(e.target.value)})}/></label><LiquidButton className="button primary" disabled={saving} onClick={saveRules}>{saving?'保存中…':'保存阈值'}</LiquidButton><LiquidButton className="button" disabled={saving} onClick={()=>setEditing(false)}>取消</LiquidButton></div><p className="muted-text">阈值适用于所有店铺和集群，含停售货号。</p></section>}
    {busy&&<div className="notice neutral" role="status">正在读取 {progress}。完整区间成功后才计入统计，首次回查可能需要几分钟。</div>}
    {error&&<IssueFold dataIssue label="异常"><div className="notice error" role="alert">{error}</div></IssueFold>}{message&&!busy&&<div className="notice neutral" role="status">{message}</div>}
    <p className="muted-text">截至 {data?.inactivity?.today?shiftDay(data?.inactivity.today,-1):'昨天'}（莫斯科时间） · {scope==='store'?'整店统计':'按发货集群统计'}</p>
    <section className="metrics"><MetricGlass><span>有库存无销量记录</span><strong>{known.length}<small>条</small></strong></MetricGlass><MetricGlass><span>滞销预警</span><strong className="orange-text">{alerts.length}<small>条</small></strong><p>其中 {alerts.filter((r)=>r.inactivity.level==='critical').length} 条严重预警</p></MetricGlass><MetricGlass><span>预警可售库存</span><strong>{number(alerts.reduce((n:number,r)=>n+(r.available??0),0))}<small>件</small></strong></MetricGlass><MetricGlass><span>待核实记录</span><strong>{filtered.filter((r)=>r.inactivity.level==='unknown').length}<small>条</small></strong><p>数据不足、过期或集群未匹配</p></MetricGlass></section>
    <section className="panel"><div className="panel-head"><div><h2>无日销 · 滞销明细 <span className="count">{filtered.length}</span></h2></div><LiquidButton className="button small" disabled={!filtered.length} onClick={exportCsv}>导出滞销清单</LiquidButton></div><div className="table-controls work-filter-surface"><SkuCategoryFilter value={category} onChange={setCategory}/><input aria-label="搜索滞销货号" placeholder="搜索货号、名称或店铺" value={search} onChange={e=>setSearch(e.target.value)}/><FilterSelect aria-label="滞销预警级别" value={level} onValueChange={nextValue=>setLevel(nextValue)}><option value="all">全部级别</option>{Object.entries(levels).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}</FilterSelect><FilterSelect aria-label="最少无销量天数" value={minDays} onValueChange={nextValue=>setMinDays(Number(nextValue))}>{[1,7,14,30,60,90].map(n=><option key={n} value={n}>无销量 ≥ {n} 天</option>)}</FilterSelect></div>
    {!data&&!error?<TableSkeleton columns={9} rows={8} label="正在读取库存"/>:data&&<>
    <div className="table-scroll wb-table-scroll"><table className="idle-table wb-table wb-freeze-1">
      <thead><tr><th>货号</th>
        <th>分类</th>
        <th>店铺 / {scope==='store'?'范围':'集群'}</th>
        <th className="num">可售库存</th>
        <th className="num">近期日销</th>
        <th className="num">连续无销量天数</th>
        <th className="num">最近查到的销售日</th>
        <th>预警 / 数据状态</th>
        <th>操作</th></tr></thead>
      <tbody>{filtered.slice((currentPage-1)*20,currentPage*20).map((r)=>{const idle=r.inactivity,l=levels[idle.level]||levels.unknown;return <tr key={r.id}><td><b>{r.offer}</b>{r.stop?.stopped&&<small>已停售 · 库存仍需处理</small>}</td>
        <td>{categories.label(r.storeId,r.offer,r.sku)}</td>
        <td>{r.store}<small>{clusterLabel(r.cluster)}{scope==='store'?` · ${r.clusterCount} 个库存集群`:''}</small></td>
        <td className="num"><b>{number(r.available)}</b><small>{r.stale?'库存已过期':'件'}</small></td>
        <td className="num">{tableValue(idle.recentDaily?.toLocaleString('zh-CN',{maximumFractionDigits:2}))}<small>近 {data?.settings.days} 天 · 件/天</small></td>
        <td className="num"><b className={idle.level==='critical'||idle.level==='warning'?'orange-text':''}>{idle.days===null?'待核实':`${idle.lowerBound?'≥ ':''}${idle.days} 天`}</b><small>{idle.days===null?'等待有效数据':idle.lowerBound?'已确认下限':'连续完整自然日'}</small></td>
        <td className="num">{idle.lastSale||'回查范围内未确认'}<small>截至 {idle.through}</small></td>
        <td><span className={'badge '+l.color}><i/>{l.label}</span><small className="idle-reason">{idle.reason||(idle.lowerBound?'未查到更早销售，仅报告已覆盖天数':'最近销售后连续无订单')}</small></td>
        <td><LiquidButton className="button small" onClick={()=>onDetail(r)}>查看库存</LiquidButton></td></tr>;})}
      </tbody>
    </table></div>
    {!filtered.length&&<div className="empty"><h3>没有匹配的滞销记录</h3><p>调整筛选，或更新 90 天销量。</p></div>}
    <div className="table-foot"><span>共 {filtered.length} 条</span><div><button disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>上一页</button><span>{currentPage} / {pageCount}</span><button disabled={currentPage===pageCount} onClick={()=>setPage(currentPage+1)}>下一页</button></div></div>
    </>}
  </section>
    <details className="operation-details"><summary>无销量天数怎么算</summary><p>按非取消 FBO 订单统计完整自然日。整店模式下，任一集群售出都会重新计时。“≥”表示已确认的无销量天数下限。缺货或新品可结合库存历史核对。</p></details>
  </div>;
}
