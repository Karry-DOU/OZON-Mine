'use client';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {TriangleAlert,X} from 'lucide-react';
import './replenishment-mobile.css';

const Destination=createContext<HTMLDivElement|null>(null);
export function IssueArea({children}:{children:ReactNode}){
  const [host,setHost]=useState<HTMLDivElement|null>(null);
  return <Destination.Provider value={host}>
    <IssueTarget.Provider value={setHost}>{children}</IssueTarget.Provider>
  </Destination.Provider>
}
const IssueTarget=createContext<(node:HTMLDivElement|null)=>void>(()=>{});
export function IssueDot(){
  const target=useContext(IssueTarget);
  const dialog=useRef<HTMLDialogElement>(null);
  const host=useContext(Destination);
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    if(!host)return;
    const refresh=()=>{
      setVisible(host.childElementCount>0);
      if(!host.childElementCount)dialog.current?.close();
    };
    refresh();
    const observer=new MutationObserver(refresh);
    observer.observe(host,{childList:true});
    return ()=>observer.disconnect();
  },[host]);
  return <>
    {visible&&<button type="button" className="data-dot" aria-haspopup="dialog" aria-label="查看数据异常" onClick={()=>dialog.current?.showModal()}><span aria-hidden="true">!</span></button>}
    <dialog ref={dialog} className="data-notes" aria-label="数据异常详情" onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}>
      <div className="data-notes-inner">
        <div className="data-notes-head"><strong>数据异常详情</strong><button aria-label="关闭详情" type="button" onClick={()=>dialog.current?.close()}><X size={19}/></button></div>
        <div ref={target} onClick={e=>{if((e.target as Element).closest('button,a'))dialog.current?.close()}}/>
      </div>
    </dialog>
  </>;
}
export function IssueFold({label,children,plain=false,dataIssue=false}:{label:string;children:ReactNode;plain?:boolean;dataIssue?:boolean}){
  const host=useContext(Destination);
  if(plain)return <>{children}</>;
  if(dataIssue&&host)return createPortal(<section className="data-note"><h3>{label}</h3>{children}</section>,host);
  return <details className="issue-fold">
    <summary><TriangleAlert size={17} aria-hidden="true"/>{label}</summary>
    <div className="issue-body">{children}</div>
  </details>;
}
