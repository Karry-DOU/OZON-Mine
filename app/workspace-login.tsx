'use client';
import {useEffect,useState} from 'react';

export function WorkspaceLogin({onReady}:{onReady:()=>void}){
 const [form,setForm]=useState<{csrf:string;setup:boolean}>(),[error,show]=useState(''),[busy,setBusy]=useState(false);
 const [attempt,retry]=useState(0);
 useEffect(()=>{
   const ac=new AbortController();
   fetch('/api/report?path=/login',{cache:'no-store',signal:ac.signal}).then(async r=>{
    if(!r.ok)throw Error('登录服务未连接');
    const data=await r.json() as {csrf:string;setup:boolean};
    if(!ac.signal.aborted)setForm(data)
   }).catch(e=>{if(!ac.signal.aborted)show(e.message)});
   return ()=>ac.abort()
 },[attempt]);
 return <form className="workspace-login panel" onSubmit={async e=>{
   e.preventDefault();if(!form||busy)return;
   const node=e.currentTarget,body=new FormData(node);
   body.set('csrf',form.csrf);setBusy(true);show('');
   try{
     const r=await fetch('/api/report?path=/login',{method:'POST',body});
     if(!r.ok)throw Error((await r.json() as {error:string}).error);
     onReady()
   }catch(e){show((e as Error).message);retry(n=>n+1)}
   finally{node.reset();setBusy(false)}
 }}>
 <h2>{form?.setup?'设置本机管理口令':'登录运营工作台'}</h2>
 <label>管理口令<input type="password" required minLength={12} name="password" placeholder={form?.setup?'至少 12 位':'请输入管理口令'} autoComplete={form?.setup?'new-password':'current-password'}/></label>
 {error&&<p role="alert">{error}</p>}
 {!form&&error?<button type="button" className="button" onClick={()=>retry(n=>n+1)}>重新连接</button>:
 <button className="button primary" disabled={!form||busy}>{busy?'验证中…':form?.setup?'保存并进入':'登录'}</button>}
 </form>
}
