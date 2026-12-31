'use client';
import {TableSkeleton} from './table-skeleton';
import {IssueFold} from "./issue-fold";
import {SyncButton} from './sync-button';
import {FilterSelect} from './filter-select';
import {SkuCategoryFilter, useSkuCategories} from './sku-category-context';
import {everyHalfHour} from './sync-clock';
import {useCallback,useEffect,useEffectEvent,useRef,useState,type ReactNode} from 'react';
import {clusterLabel} from '../lib/cluster-label';
import {supplyStatus} from '../lib/fbo-supplies';
import type {SyncedOrder} from '../lib/fbo-sync';
import {deduction,inboundKind,type Plan} from '../lib/replenishment';
type DeductionProps={apiPlans:Plan[];renderControl:(plan:Plan)=>ReactNode};
type Store={id:string;name:string;enabled:boolean;supplyClusters:Record<string,string>};
type View={at:string|null;total:number;orders:SyncedOrder[];next:string};
const time=(s:string)=>s?new Date(s).toLocaleString('zh-CN',{timeZone:'Europe/Moscow',hour12:false}):'未预约';
function plannedTotal(order:SyncedOrder){
  if(!order.supplies.length||order.supplies.some(s=>!Array.isArray(order.items[s.id])))return '待提供';
  return order.supplies.reduce((total,s)=>total+order.items[s.id].reduce((n,item)=>n+item.quantity,0),0);
}
export function FboSupplies({stores,plans,onRefresh,apiPlans,renderControl}:DeductionProps&{stores:Store[];plans:Plan[];onRefresh:()=>Promise<void>}){
  const [choice,setChoice]=useState('');const active=stores.filter(s=>s.enabled),store=active.find(s=>s.id===choice)||active[0];
  if(!store)return null;
  const storePicker=<FilterSelect aria-label="FBO 供货店铺" value={store.id} onValueChange={nextValue=>setChoice(nextValue)}>{active.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</FilterSelect>;
  return <section className="panel fbo-panel"><div className="panel-head"><div><h2>Ozon FBO 供货单</h2></div></div>
    {active.map((s,slot)=><StoreOrders slot={slot} key={s.id} id={s.id} name={s.name} visible={store.id===s.id} storePicker={storePicker} clusters={s.supplyClusters||{}} onRefresh={onRefresh} plans={plans.filter(p=>p.storeId===s.id)} apiPlans={apiPlans.filter(p=>p.storeId===s.id)} renderControl={renderControl} />)}</section>;
}
function StoreOrders({slot,id,name,visible,storePicker,plans,onRefresh,clusters,apiPlans,renderControl}:DeductionProps&{slot:number;id:string;name:string;visible:boolean;storePicker:ReactNode;plans:Plan[];clusters:Record<string,string>;onRefresh:()=>Promise<void>}){
  const categories=useSkuCategories();
  const [category,setCategory]=useState('');
  const [view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[count,setCount]=useState(0);
  const [cursors,setCursors]=useState<string[]>(['']),[expanded,setExpanded]=useState('');
  const ctl=useRef<AbortController|null>(null),running=useRef(false);
  const preference='kroom:fbo-auto:'+id;
  const [auto,setAuto]=useState(()=>{try{return localStorage.getItem(preference)==='1'}catch{return false}}),allowAuto=useRef(false);
  function changeAuto(enabled:boolean){
    setAuto(enabled);
    try{localStorage.setItem(preference,enabled?'1':'0');}catch{}
  }
  const cursor=cursors[cursors.length-1],pageRef=useRef(cursor);
  useEffect(()=>{pageRef.current=cursor},[cursor]);
  const load=useCallback(async(before:string,signal:AbortSignal)=>{
    const r=await fetch('/api/fbo-supplies?'+new URLSearchParams({id,before}),{cache:'no-store',signal});
    const json=await r.json() as View&{error?:string};
    if(!r.ok)throw Error(json.error||'供货数据读取失败');
    if(!signal.aborted&&before===pageRef.current)setView(json);
  },[id]);
  const [done,setDone]=useState(false);
  async function sync(force:boolean,signal=ctl.current?.signal){
    if(!signal||running.current||signal.aborted)return;
    running.current=true;setBusy(true);setDone(false);setError('');setCount(0);
    try{
      let first=true;
      while(!signal.aborted){
        if(!force&&(!allowAuto.current||document.hidden))return;
        const res=await fetch('/api/fbo-supplies',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({id,force:first&&force,source:force?'manual':'poll'})});
        const json=await res.json() as {pending:boolean;count?:number;error?:string};first=false;
        if(!res.ok)throw Error(json.error||'供货同步失败');
        if(!json.pending){setCursors(['']);pageRef.current='';await load('',signal);if(json.count!=null)await onRefresh();if(!signal.aborted)setDone(true);return;}
        if(json.count!=null)setCount(json.count);
        await new Promise(resolve=>setTimeout(resolve,1000));
      }
    }catch(e){if(!signal.aborted)setError((e as Error).message);}finally{if(ctl.current?.signal===signal){running.current=false;if(!signal.aborted)setBusy(false);}}
  }
  useEffect(()=>{
    const controller=new AbortController();ctl.current=controller;
    return ()=>{controller.abort();running.current=false;};
  },[id]);
  const syncScheduled=useEffectEvent(()=>sync(false));
  useEffect(()=>{
    if(!visible||!auto)return;
    allowAuto.current=true;
    const stop=everyHalfHour('supply:'+id,()=>void syncScheduled(),undefined,slot);
    return ()=>{allowAuto.current=false;stop();};
  },[id,visible,auto,slot]);
  const pageKey=JSON.stringify([id,cursor,visible]);
  const [previousPage,setPreviousPage]=useState(pageKey);
  if(previousPage!==pageKey){setPreviousPage(pageKey);setExpanded('')}
  useEffect(()=>{
    if(!visible)return;
    const controller=new AbortController();
    load(cursor,controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[load,cursor,visible]);
  if(!visible)return error?<IssueFold dataIssue label="异常"><p className="notice error" role="alert">{name} · {error}</p></IssueFold>:null;
  return <><div className="ops-toolbar fbo-controls work-filter-surface">{storePicker}<span>{view?.at?'上次完整同步 '+time(view.at)+'（莫斯科） · '+view.total+' 单':'尚无完整同步记录'}</span>
    <label className="checkbox"><input type="checkbox" checked={auto} onChange={e=>changeAuto(e.target.checked)}/>每 2 小时检查未完成供货单</label>
    {busy&&<span role="status">已读取 {count} 单</span>}
    <SyncButton className="button" running={busy} success={done} busyLabel="同步中" onClick={()=>sync(true)}>同步 FBO 供货单</SyncButton></div>
    {error&&<IssueFold dataIssue label="异常"><p className="notice error" role="alert">{error}</p></IssueFold>}
    {!view?.orders.length?(busy||!view&&!error?<TableSkeleton columns={6} rows={5} label="正在读取供货单"/>:
      <p className="muted-text fbo-controls">{view?.at?'该店铺暂无供货单':'等待同步'}</p>):<>
    <div className="table-scroll wb-table-scroll"><table className="wb-table wb-freeze-1"><thead><tr><th>供货单号</th><th>供货单状态</th><th className="num">预约送仓（莫斯科）</th><th className="num">分仓数</th><th className="num">计划总件数</th><th>货号明细</th></tr></thead><tbody>{view.orders.map(o=><tr key={o.id}><td>{o.number}</td><td>{supplyStatus(o.state)}</td><td className="num">{time(o.slot)}</td><td className="num">{o.supplies.length}</td><td className="num">{plannedTotal(o)}</td><td><button className="fee-offer" onClick={()=>setExpanded(expanded===o.id?'':o.id)}>{expanded===o.id?'收起':'查看'}明细</button></td></tr>)}</tbody></table></div>
    {view.orders.filter(o=>o.id===expanded).map(o=><div className="fbo-detail" key={o.id}><div className="table-controls work-filter-surface"><h3>供货单 {o.number}</h3><SkuCategoryFilter value={category} onChange={setCategory}/></div>{!o.supplies.length&&<p>平台尚未提供分仓明细。</p>}{o.supplies.map(s=>{
      const items=o.items[s.id]??[];
      const matching=items.filter(item=>categories.matches(category,id,item.offer,item.sku));
      return <div key={s.id}><h4>送仓编号 {s.id} · {supplyStatus(s.state)}</h4><p>{s.warehouse||'仓库待分配'}{s.clusterId?' · '+(clusterLabel(clusters[s.clusterId])||'集群待匹配')+'（'+s.clusterId+'）':''}</p>
    {matching.length?<div className="table-scroll"><table><thead><tr><th>卖家货号</th><th>Ozon SKU</th><th>分类</th><th className="num">计划件数</th><th className="num">本地计划件数（按货号）</th><th>计划集群</th><th>类型 / 抵扣</th></tr></thead><tbody>{matching.map(item=>{
      const matched=plans.filter(p=>p.offer===item.offer&&(p.externalBatch===s.id||(o.supplies.length===1&&p.externalBatch===o.number))&&p.status!=='cancelled');
      const inbound=apiPlans.filter(p=>p.fboOrderId===o.id&&p.fboSupplyId===s.id&&
        (item.offer?p.offer===item.offer:p.skus?.includes(item.sku)));
      const first=matching.find(i=>item.offer?i.offer===item.offer:i.sku===item.sku)===item;
      return <tr key={item.sku||item.offer}><td>{item.offer||'未匹配货号'}</td><td>{item.sku||'待同步'}</td><td>{categories.label(id,item.offer,item.sku)}</td><td className="num">{item.quantity}</td><td className="num">{matched.length?matched.reduce((sum,p)=>sum+p.quantity,0):'未关联'}</td><td>{clusterLabel(clusters[s.clusterId])||[...new Set(matched.map(p=>clusterLabel(p.cluster)))].join('、')||'—'}</td><td>{!inbound.length?'—':!first?'同货号合并':inbound.map(p=><div key={p.id}>
        {inboundKind(p)==='transit'?'在途':'申请中'} · {deduction(p)} / {p.quantity-p.received} 件{renderControl(p)}
      </div>)}</td></tr>;
    })}</tbody></table></div>:<p>{items.length?'该分类暂无商品':s.bundle?'商品包为空':'平台尚未提供商品包'}</p>}</div>;})}</div>)}
    <div className="table-foot"><span>第 {cursors.length} 页</span><div><button disabled={busy||cursors.length===1} onClick={()=>setCursors(c=>c.slice(0,-1))}>上一页</button><button disabled={busy||!view.next} onClick={()=>setCursors(c=>[...c,view.next])}>下一页</button></div></div></>}
    <p className="muted-text fbo-controls">待入库不含已完成、取消或逾期单据</p></>;
}
