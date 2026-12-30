'use client';
import {RefreshCw} from 'lucide-react';
import {useState,useEffect} from 'react';

export function LedgerSync({reload}:{reload:()=>void}){
 const [pending,setPending]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
   const controller=new AbortController();
   async function check(){
     try{
       const r=await fetch('/api/ledger-sync',{cache:'no-store',signal:controller.signal});
       if(!r.ok)throw Error();
       const status=await r.json() as {pending:string|null};
       if(controller.signal.aborted)return;
       if(pending&&!status.pending)reload();
       setPending(status.pending);
       setError('');
     }catch{if(!controller.signal.aborted)setError('同步状态暂不可用')}
   }
   if(!busy)void check();
   const timer=setInterval(()=>{if(!document.hidden&&!busy)void check()},pending?10000:120000);
   return ()=>{controller.abort();clearInterval(timer)};
 },[pending,busy,reload]);
 async function sync(){
   setBusy(true);setError('');
   try{
     const r=await fetch('/api/ledger-sync',{method:'POST',headers:{'X-Sync-Action':'refresh'}});
     if(!r.ok)throw Error();
     const status=await r.json() as {pending:string|null};
     setPending(status.pending);
     if(!status.pending)reload();
   }catch{setError('提交失败，请重试')}finally{setBusy(false)}
 }
 return <>
   <button className="rail-settings" aria-label="同步账本" onClick={sync} disabled={!!pending||busy}
     title={pending?'已排队，等待本机服务同步。电脑离线时仍可查看上次账本。':'从本机数据库同步到云端，不请求 Ozon'}>
     <RefreshCw size={16}/><span>{pending?'等待同步':busy?'提交中':'同步账本'}</span>
   </button>
   {error&&<small role="status">{error}</small>}
 </>
}
