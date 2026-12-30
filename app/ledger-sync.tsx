'use client';
import {PanelSkeleton} from './table-skeleton';
import {Check,ChevronRight,Clock,CloudUpload,TriangleAlert,X} from 'lucide-react';
import {useState,useEffect,useRef} from 'react';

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

function formatTime(value?:string){
  if(!value||!Number.isFinite(Date.parse(value)))return '暂无记录';
  return new Date(value).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
}

export function LedgerSync({reload,generatedAt}: {reload: () => void; generatedAt?:string}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [status,setStatus]=useState<Status>();
  const [busy,setBusy]=useState<'submit'|'check'|null>(null);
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
        if(pending&&!result.pending&&result.configured){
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
    setBusy(submit?'submit':'check');setDone(false);setError('');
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
      setBusy(null);
    }
  }

  const warning=!!(error||offline||delayed);
  const Icon=warning?TriangleAlert:waiting?Clock:done?Check:CloudUpload;
  const label=error?'账本状态异常':offline?'账本未连接':delayed?'账本同步延迟':
    waiting?'账本已排队':busy==='submit'?'账本提交中':done?'账本已同步':'账本同步';
  const message=busy==='submit'?'正在提交账本同步请求…':busy?'正在检查账本状态…':error||
    (offline?'请管理员检查本机报表服务配置。':delayed?'已等待至少 5 分钟，请检查本机报表服务是否运行。':
      waiting?'已排队，等待本机报表服务确认。页面会自动检查进度。':
      done?'账本已同步。':'当前没有排队中的同步任务。');
  const action=busy==='submit'?'正在提交…':busy?'正在检查…':error||offline?'重新检查':waiting?'检查进度':'上传本机账本';
  const title=label+' · 本机账本上传至云端工作台，查看详情';
  return <>
    <button type="button" className="ledger-trigger" aria-haspopup="dialog" aria-label={title}
      title={title} data-warning={warning} onClick={()=>dialog.current?.showModal()}>
      <Icon size={19} aria-hidden="true"/>
      <span className="ledger-copy"><b>{label}</b><small>本机 → 云端</small></span>
      <ChevronRight className="ledger-more" size={15} aria-hidden="true"/>
    </button>
    <dialog ref={dialog} className="ledger-dialog" aria-labelledby="ledger-title"
      onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}>
      <div className="ledger-body">
        <header><h2 id="ledger-title">账本同步</h2>
          <button type="button" aria-label="关闭账本详情" onClick={()=>dialog.current?.close()}><X size={18}/></button>
        </header>
        <p>将本机报表服务生成的账本上传到云端工作台。此操作不会从 Ozon 拉取新数据。</p>
        <dl>
          <div><dt>当前账本生成时间</dt><dd>{formatTime(generatedAt)}</dd></div>
          {pending&&<div><dt>请求提交时间</dt><dd>{formatTime(pending)}</dd></div>}
        </dl>
        {!status&&!error&&!busy?<PanelSkeleton lines={1} label="正在读取账本状态"/>:
          <p role="status" data-warning={warning}>{message}</p>}
        <button type="button" className="ledger-action" disabled={!!busy||done||(!status&&!error)}
          onClick={sync}>{action}</button>
      </div>
    </dialog>
  </>;
}
