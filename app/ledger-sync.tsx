'use client';
import {Clock,RefreshCw} from 'lucide-react';
import {useState,useEffect,useRef} from 'react';
import {SyncButton} from './sync-button';

type Status={pending:string|null; delayed:boolean; configured:boolean};
const endpoint='/api/ledger-sync';

async function readStatus(signal:AbortSignal,submit=false):Promise<Status>{
  const r=await fetch(endpoint,{
    cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
    ...(submit?{method:'POST',headers:{'X-Sync-Action':'refresh'}}:{}),
  });
  if(!r.ok)throw Error(r.status===403?'仅限管理员同步账本':'同步状态暂不可用');
  const value=await r.json() as Status;
  if(value.pending!==null&&typeof value.pending!=='string')throw Error('同步状态暂不可用');
  return value;
}

export function LedgerSync({reload}: {reload: () => void}) {
  const [status,setStatus]=useState<Status>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [done,setDone]=useState(false);
  const pending=status?.pending;
  const waiting=!!pending;
  const delayed=status?.delayed;
  const offline=status?.configured===false;
  const reloadRef=useRef(reload);
  const initialRead=useRef(true);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>{reloadRef.current=reload},[reload]);

  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>;
    let disposed=false;
    let polling:AbortController|undefined;
    async function poll(){
      if(disposed||active.current||document.hidden)return;
      initialRead.current=false;
      clearTimeout(timer);
      const controller=new AbortController();
      polling=controller;
      active.current=controller;
      let next=120000;
      try{
        const result=await readStatus(controller.signal);
        if(disposed||controller.signal.aborted)return;
        setStatus(result);
        setError('');
        if(pending&&!result.pending){
          setDone(true);
          reloadRef.current();
        }
        if(result.pending)next=result.delayed?60000:10000;
      }catch{
        if(!disposed&&!controller.signal.aborted)setError('同步状态暂不可用');
        next=30000;
      }finally{
        if(active.current===controller)active.current=null;
        if(!disposed&&!controller.signal.aborted)timer=setTimeout(poll,next);
      }
    }
    if(!busy){
      timer=setTimeout(poll,initialRead.current?0:waiting?10000:120000);
      document.addEventListener('visibilitychange',poll);
    }
    return ()=>{
      disposed=true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',poll);
      polling?.abort();
      if(active.current===polling)active.current=null;
    };
  },[pending,busy,waiting]);

  useEffect(()=>{
    if(!done)return;
    const timer=setTimeout(()=>setDone(false),1500);
    return ()=>clearTimeout(timer);
  },[done]);

  useEffect(()=>()=>active.current?.abort(),[]);

  async function sync(){
    if(busy)return;
    // A queued ticket is owned by the local service. Rechecking it never
    // replaces it or acknowledges completion on the service's behalf.
    const submit=!!status&&!waiting&&!offline&&!error;
    active.current?.abort();
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);setDone(false);setError('');
    try{
      const result=await readStatus(controller.signal,submit);
      setStatus(result);
      if((waiting||submit)&&!result.pending&&result.configured){
        setDone(true);
        reloadRef.current();
      }
    }catch(e){
      setError(e instanceof Error&&e.message==='仅限管理员同步账本'?e.message:'同步状态暂不可用');
    }finally{
      if(active.current===controller)active.current=null;
      setBusy(false);
    }
  }

  const label=error?'检查同步状态':offline?'服务未连接':waiting?delayed?'等待本机响应':'账本已排队':done?'账本已同步':'同步账本';
  const title=error?'点击检查账本同步状态':offline?'请管理员检查本机报表服务配置':waiting?
    '提交于 '+new Date(pending).toLocaleString('zh-CN')+'，等待本机服务回执。点击检查进度，不重复提交。':
    '从本机数据库同步到云端，不请求 Ozon';
  return <>
    <SyncButton className="rail-settings" aria-label={label} disabled={!status&&!error}
      running={busy} success={done&&!error} busyLabel={waiting||error||offline?'检查中':'提交中'}
      onClick={sync} title={title}>
      {waiting?<Clock size={16}/>:<RefreshCw size={16}/>}
      <span className="nav-title">{label}</span>
    </SyncButton>
    {(error||delayed||offline)&&<small role="status">{error||(offline?'请检查本机服务配置':'已等待 5 分钟以上，请检查本机服务')}</small>}
  </>;
}
