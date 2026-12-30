'use client';
import {returnDisplay} from '../lib/returns-display';
import {ReturnBreakdown,type ReturnBreakdownProps} from './reason-breakdown';
import {TableSkeleton,PanelSkeleton} from './table-skeleton';
import {useLayoutEffect,useEffect,useRef,useState} from 'react';
import type {Choice,Context} from './workbench-scope';
import {operations,monitorViews} from './operations-merge';
type Manifest=Record<string,string>;
let assets:Promise<Manifest>|undefined;
function loadAssets(){
 return assets??=fetch('/native-report.manifest.json',{cache:'no-store'}).then(async r=>{
   if(!r.ok)throw Error('无法读取报表资源清单');
   return r.json() as Promise<Manifest>;
 }).catch(e=>{assets=undefined;throw e});
}
function url(name:string,manifest:Manifest){
 const version=manifest[name];
 if(!version)throw Error('缺少报表资源 '+name);
 return '/'+name+'?v='+version;
}
let script:Promise<void>|undefined;
function loadRenderer(manifest:Manifest){
 const src=url('native-report.js',manifest);
 return script??=new Promise<void>((resolve,reject)=>{
  const s=document.createElement('script');
  s.src=src;s.onload=()=>resolve();s.onerror=()=>{script=undefined;s.remove();reject(Error('图表组件加载失败'))};
  document.head.appendChild(s)
 });
}
function stylesheet(root:ShadowRoot,href:string){
 return new Promise<void>((resolve,reject)=>{
   const link=document.createElement('link');link.rel='stylesheet';link.href=href;
   link.onload=()=>resolve();link.onerror=()=>reject(Error('图表样式加载失败'));root.append(link)
 });
}
type ReportEngine={update(index:number,monitor:boolean,choice:Choice,ctx:Context):void};
declare global {interface Window {createReportView(root:ShadowRoot,ctx:Context,request:(path:string,opts:RequestInit)=>Promise<unknown>,navigate:(index:number,period?:string|{start:string;end:string})=>void,reload:()=>void,registry:()=>void,signal:AbortSignal,upload:unknown,excel:()=>Promise<unknown>,returns:typeof returnDisplay & {render:(value:ReturnBreakdownProps|null)=>void}):ReportEngine}}
type Props={ctx:Context;choice:Choice;tab:string;reload:()=>void;go:(tab:string)=>void;registry:()=>void};
export function NativeReport({ctx,choice,tab,reload,go,registry}:Props){
 const host=useRef<HTMLDivElement>(null);
 const [breakdown,setBreakdown]=useState<ReturnBreakdownProps|null>(null);
 const latest=useRef({ctx,go,reload,registry,tab});
 useLayoutEffect(()=>{latest.current={ctx,go,reload,registry,tab}},[ctx,go,reload,registry,tab]);
 const [engine,setEngine]=useState<ReportEngine>(),[error,setError]=useState('');
 useEffect(()=>{
  const node=host.current!,root=node.shadowRoot||node.attachShadow({mode:'open'});
  const ac=new AbortController();
  const shell=document.createElement('div');shell.className='merged';shell.lang='zh';
  const body=document.createElement('div');body.className='report-body';
  body.innerHTML='<div class="content"><div id="bodyContent"><span id="period" hidden></span><div id="filters" hidden></div><main id="main"></main></div></div><dialog id="picker"></dialog><dialog id="modal"><button type="button" id="close" aria-label="关闭">×</button><section id="inside"></section></dialog>';
  shell.appendChild(body);root.replaceChildren(shell);
  const request=async(path:string,opts:RequestInit)=>{
   const [name,query='']=path.split('?');
   const r=await fetch('/api/report?path='+encodeURIComponent(name)+'&'+query,{...opts,signal:ac.signal,cache:'no-store'});
   if(r.status===401){latest.current.reload();throw Error('请重新登录')}
   return r
  };
  loadAssets().then(async manifest=>{
   if(ac.signal.aborted)return;
   const styles=['native-report.css','unified.css','report-layout.css'].map(name=>stylesheet(root,url(name,manifest)));
   await Promise.all([loadRenderer(manifest),...styles]);
   const {tab,ctx}=latest.current;
   if(ac.signal.aborted)return;
   const upload=tab==='dataCenter'?sessionStorage.getItem('report-import'):null;
   if(upload)sessionStorage.removeItem('report-import');
   const runtime=window.createReportView(root,ctx,request,(index,period)=>{
    if(index===-2&&typeof period==="string"&&monitorViews.includes(period)){latest.current.go(period);return}
    if(index===3)sessionStorage.setItem('report-import',JSON.stringify(period&&typeof period!=="string"?{start:period.start,end:period.end}:{}));
    const dest=Object.keys(operations).find(name=>operations[name]===(index===3?2:index));
    if(dest)latest.current.go(dest)
   },()=>latest.current.reload(),()=>latest.current.registry(),ac.signal,upload?JSON.parse(upload):null,()=>import('./fx-excel'),
    {...returnDisplay,render:setBreakdown});
   setEngine(runtime)
  }).catch(e=>{if(!ac.signal.aborted)setError(e.message)});
  return ()=>{ac.abort();root.replaceChildren()}
 },[]);
 useEffect(()=>{if(engine)engine.update(tab==="sample"?-1:operations[tab],monitorViews.includes(tab),choice,ctx)},[engine,choice,tab,ctx]);
 // Project light-DOM content into the report so it shares the theme and motion preference.
 const label=tab==='fx'?'正在读取汇率':tab==='opsStores'?'正在读取店铺':
   tab==='fees'?'正在读取词条':tab==='overview'?'正在读取库存快照':'正在读取报表';
 return <>
  {error?<div role="alert">{error}</div>:!engine&&<PanelSkeleton cards={3} label="正在加载报表"/>}
  <div className="native-report" ref={host}>
   {breakdown&&<div className="return-breakdown" slot="return-breakdown"><ReturnBreakdown {...breakdown}/></div>}
   {engine&&<div slot="report-loading">
    {tab==='overview'||tab==='fees'?<TableSkeleton columns={tab==='overview'?8:4} rows={6} label={label}/>:
      <PanelSkeleton cards={3} lines={4} label={label}/>}
   </div>}
  </div>
 </>
}
