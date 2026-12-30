'use client';

import {wasCancelled} from './request-control';
import {useEffect,useRef,useState} from 'react';
import type {Plan} from '../lib/replenishment';
import {planKey,type PlanStatusEvent} from '../lib/plan-status';
import {FeeDialog} from './price-fees';
import './plan-status.css';

type Status=Plan['status'];
export const statusLabel:Record<Status,string>={arranged:'已安排',shipped:'运输中',received:'已入库',cancelled:'已取消'};
export const statusSource=(p:Plan)=>p.statusMode==='manual'?'手动设置':'跟随同步';
export const planStatusKey=(p:Plan)=>JSON.stringify([p.storeId,p.statusStoreClientId,planKey(p)]);
type StorePermission={storeId:string;clientId:string};
type StatusAccess={editableStores:StorePermission[];viewerEmail:string};
type StatusView={plan:Plan;events:PlanStatusEvent[];nextCursor:number|null;canEdit:boolean;viewerEmail:string};
const time=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium',hour12:false});

async function request<T>(url:string,options:RequestInit={}):Promise<T>{
  const response=await fetch(url,{cache:'no-store',...options});
  const payload=await response.json().catch(error=>{if(wasCancelled(error))throw error;return null}) as (T&{error?:string})|null;
  if(!response.ok||payload===null){
    const message=response.status===401?'登录已失效，请重新登录工作台':payload?.error||'暂时无法读取补货计划，请重试';
    throw Object.assign(new Error(message),{status:response.status});
  }
  return payload;
}

export function usePlanStatusAccess(){
  const [access,setAccess]=useState<StatusAccess|null>(null);
  const [error,setError]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    request<StatusAccess>('/api/plans/status',{signal:controller.signal})
      .then(value=>{if(!controller.signal.aborted)setAccess(value);})
      .catch(()=>{if(!controller.signal.aborted){setAccess(null);setError(true);}});
    return ()=>controller.abort();
  },[attempt]);
  return {
    canEdit:(p:Plan)=>access?.editableStores.some(s=>s.storeId===p.storeId&&s.clientId===p.statusStoreClientId)??false,
    hasEditScope:!!access?.editableStores.length,viewerEmail:access?.viewerEmail,
    loading:access===null&&!error,error,retry:()=>{setAccess(null);setError(false);setAttempt(n=>n+1);}
  };
}

export function PlanStatusDialog({plan,onChanged,onClose}:{
  plan:Plan;onChanged:(plan:Plan)=>void;onClose:()=>void;
}){
  const [view,setView]=useState<StatusView|null>(null),[draft,setDraft]=useState<Status>(plan.status);
  const [refresh,setRefresh]=useState(0),[restoring,setRestoring]=useState(false);
  const [error,setError]=useState(''),[saving,setSaving]=useState(false),[more,setMore]=useState(false);
  const locked=useRef(false);
  const id=planKey(plan),clientId=plan.statusStoreClientId??'';
  const params=new URLSearchParams({id,storeId:plan.storeId,clientId}).toString();
  const pagination=useRef<AbortController|null>(null);
  const readUrl='/api/plans/status?'+params;
  useEffect(()=>{
    const controller=new AbortController();
    request<StatusView>(readUrl,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted){setView(data);setDraft(data.plan.status);}
    }).catch((e:Error)=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>{controller.abort();pagination.current?.abort()};
  },[readUrl,refresh]);
  const current=view?.plan??plan;
  async function loadMore(){
    if(!view||view.nextCursor==null||more||locked.current)return;
    const cursor=view.nextCursor;const ac=new AbortController();pagination.current=ac;
    setMore(true);setError('');
    try{
      const result=await request<StatusView>(readUrl+'&before='+encodeURIComponent(cursor),{signal:ac.signal});ac.signal.throwIfAborted();
      setView(old=>old&&old.nextCursor===cursor?{...old,events:[...old.events,...result.events],nextCursor:result.nextCursor}:old);
    }catch(e){if(!wasCancelled(e))setError((e as Error).message);}finally{if(pagination.current===ac)setMore(false);}
  }
  async function change(action:'manual'|'restore'){
    if(!view?.canEdit||locked.current)return;
    locked.current=true;setSaving(true);setError('');
    try{
      const result=await request<{plan:Plan}>('/api/plans/status',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({storeId:plan.storeId,clientId,id,action,revision:current.statusRevision??0,...(action==='manual'?{status:draft}:{})})
      });
      onChanged(result.plan);
      onClose();
    }catch(e){
      const failure=e as Error&{status?:number};
      setError(failure.message);
      if(failure.status===409||failure.status===403){
        setView(null);setRestoring(false);setRefresh(n=>n+1);
      }
    }finally{locked.current=false;setSaving(false);}
  }
  return <FeeDialog title="计划状态" locked={saving} onClose={onClose}>
    <p className="plan-status-context"><b>{plan.offer}</b><span>{plan.storeName}</span></p>
    <dl className="plan-status-facts">
      {current.source==='fbo'?<>
        <dt>{current.fboOrderNumber?'供货单号':'供货单 ID'}</dt><dd>{current.fboOrderNumber||current.fboOrderId||'未提供'}</dd>
        <dt>送仓编号</dt><dd>{current.fboSupplyId||current.externalBatch||'未提供'}</dd>
        {current.linkedLocalPlanId&&<><dt>本地计划编号</dt><dd>{current.linkedLocalPlanId}</dd></>}
      </>:<><dt>计划编号</dt><dd>{id}</dd></>}
      <dt>当前状态</dt><dd>{statusLabel[current.status]} <span className="plan-status-source">{statusSource(current)}</span></dd>
      <dt>最新同步状态</dt><dd>{current.syncedStatus?statusLabel[current.syncedStatus]:'暂无同步状态'}</dd>
    </dl>
    {current.sourceUnavailable&&<p className="notice neutral">本次供货清单未包含该计划，历史数量不计入待入库。</p>}
    {!view&&!error&&<p className="muted-text" role="status">正在核对当前账号与计划状态…</p>}
    {view&&<p className={view.canEdit?'muted-text':'notice neutral'}>{view.viewerEmail} · {view.canEdit?'可修改状态':'只读。当前账号没有补货计划状态编辑权限。'}</p>}
    {view?.canEdit&&(restoring?<div className="plan-status-edit">
      <p>{current.syncedStatus?'恢复后，当前状态将采用最新同步状态「'+statusLabel[current.syncedStatus]+'」。':'尚无同步状态。恢复后将保留「'+statusLabel[current.status]+'」，直至下一次成功同步。'}</p>
      <div className="plan-status-actions"><button type="button" className="button" disabled={saving} onClick={()=>setRestoring(false)}>返回</button>
        <button type="button" className="button primary" disabled={saving} onClick={()=>void change('restore')}>{saving?'保存中…':'确认恢复自动同步'}</button></div>
    </div>:<form className="plan-status-edit" onSubmit={e=>{e.preventDefault();void change('manual');}}>
      <label>手动状态<select value={draft} disabled={saving} onChange={e=>setDraft(e.target.value as Status)}>
        {(Object.entries(statusLabel) as [Status,string][]).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      {draft==='received'&&<p className="muted-text">保存后计划标记为“已入库”，实际入库仍为 {current.received.toLocaleString('zh-CN')} 件。</p>}
      <div className="plan-status-actions">
        {current.statusMode==='manual'&&<button type="button" className="button" disabled={saving} onClick={()=>{setError('');setRestoring(true);}}>恢复自动同步</button>}
        <button type="submit" className="button primary" disabled={saving||current.statusMode==='manual'&&draft===current.status}>{saving?'保存中…':'保存手动状态'}</button>
      </div>
    </form>)}
    {error&&<p className="notice error" role="alert">{error} {!view&&<button className="text-button" onClick={()=>{setError('');setRefresh(n=>n+1);}}>重试</button>}</p>}
    <section className="plan-status-history" aria-label="状态变更记录">
      <h3>变更记录 <small>北京时间（UTC+8）</small></h3>
      {view&&(view.events.length?<ol>{view.events.map(event=><li key={event.id}>
        <b>{event.action==='manual'?'手动设置':'恢复自动同步'}</b><span>{statusLabel[event.before]} → {statusLabel[event.after]}</span>
        <small>{event.actor} · <time dateTime={event.at}>{time.format(new Date(event.at))}</time></small>
      </li>)}</ol>:<p>暂无变更记录</p>)}
      {view?.nextCursor!=null&&<button className="text-button" disabled={more||saving} onClick={()=>void loadMore()}>{more?'读取中…':'查看更早记录'}</button>}
    </section>
  </FeeDialog>;
}
