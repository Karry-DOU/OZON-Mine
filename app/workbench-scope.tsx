'use client';
import type {DashboardData,ScopeItem,ScopeMatch,StoreStatus} from '../lib/inventory-types';
import {useRef,useMemo,useState,useEffect,useCallback} from 'react';
import {FilterSelect} from './filter-select';
import {groups,parentView} from './operations-merge';
export const empty={shop:'',project:'',sub:'',product:''};
export type Choice=typeof empty;
type Item={s:string;project:string;sub:string;name:string;k:string;offer:string};
export type Context={csrf:string;items:Item[];ver:number;synced?:string;revision?:string};
const specs=[['shop','店铺','s'],['project','项目','project'],['sub','子项目','sub'],['product','品名','name']] as const;
export function routeId(hash:string){
 const aliases:Record<string,string>={stockReport:'overview',stores:'opsStores','sku-categories':'skuReport'};
 const key=Object.hasOwn(aliases,hash)?aliases[hash]:hash;
 return groups.some(g=>g.items.some(([id])=>id===parentView(key)))?key:'sales';
}
export function useWorkbench(enabled:boolean,stores:StoreStatus[]){
 const [ctx,setCtx]=useState<Context|null>(null),[choice,set]=useState(empty),[epoch,refresh]=useState(0);
 const [status,state]=useState('loading');
 const reload=useCallback(()=>refresh(i=>i+1),[]);
 useEffect(()=>{
   if(!enabled)return;
   const ac=new AbortController();
   fetch('/api/report?path=/workbench-context',{signal:ac.signal,cache:'no-store'}).then(async r=>{
    if(r.status===401){setCtx(null);state('auth');location.replace('/auth/login');return}
    if(!r.ok)throw Error();
    const c=await r.json() as Context;
    if(!ac.signal.aborted){setCtx(prev=>prev?.revision===c.revision?prev:c as Context);state('ready')}
   }).catch(()=>{if(!ac.signal.aborted){state('error');setCtx(null)}});
   return ()=>ac.abort()
 },[enabled,epoch]);
 useEffect(()=>{
   if(!enabled)return;
   const check=()=>{if(!document.hidden)reload()};
   const timer=setInterval(check,120000);
   document.addEventListener('visibilitychange',check);
   window.addEventListener('ledger:changed',reload);
   return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',check);window.removeEventListener('ledger:changed',reload)};
 },[enabled,reload]);
 async function logout(){
   const r=await fetch('/auth/logout',{method:'POST'});
   if(r.ok)location.replace('/auth/login');
 }
 const scope=useMemo(()=>{
  const rows=ctx?.items||[];
  const options=specs.map(([key,label,field],index)=>{
    const available=visible(index);
    const list=new Set(available.map(r=>r[field]).filter(Boolean));
    if(key==='shop')for(const s of stores)if(s.enabled)list.add(s.name);
    return {key,label,values:Array.from(list).sort((a,b)=>a.localeCompare(b,'zh'))}
  });
  function visible(end:number){
   const filters=specs.slice(0,end);
   return rows.filter(row=>filters.every(([key,,field])=>!choice[key]||row[field]===choice[key]));
  }
  const ids=new Map(stores.map(s=>[s.id,s.name]));
  const products=new Set(visible(specs.length).flatMap(r=>[r.s+'|o|'+r.offer,r.s+'|k|'+r.k]));
  const constrained=!!(choice.project||choice.sub||choice.product);
  function matches(r:ScopeItem){
   const name=ids.get(r.storeId??"")||r.store||r.shop;
   return (!choice.shop||name===choice.shop)&&(!constrained||products.has(name+'|o|'+r.offer)||products.has(name+'|k|'+r.sku)||Array.from(r.skus||[]).some(k=>products.has(name+'|k|'+k)))
  }
  return {matches,options,constrained}
 },[ctx,choice,stores]);
 return {...scope,ctx,status,reload,logout,choice,set}
}
export function ScopeControls({model,change}:{model:ReturnType<typeof useWorkbench>;change:(next:Choice)=>void}){
 const [expanded,setExpanded]=useState(false);
 const count=Object.values(model.choice).filter(Boolean).length;
 const trigger=useRef<HTMLButtonElement>(null);
 return <>
 <button className="filter-toggle" ref={trigger} type="button" aria-expanded={expanded} aria-controls="business-scope" onClick={()=>setExpanded(v=>!v)}>筛选{count?' · '+count:''}<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg></button>
 <div id="business-scope" data-expanded={expanded} onKeyDown={e=>{
   if(e.key==='Escape'&&!e.defaultPrevented&&expanded){setExpanded(false);trigger.current?.focus()}
 }} className="global-scope" role="group" aria-label="业务筛选">
 {model.options.map(({key,label,values},i)=><FilterSelect key={key} aria-label={label} value={model.choice[key]}
 onValueChange={v=>{
   const next={...model.choice,[key]:v};
   for(const [k] of specs.slice(i+1))next[k]='';
   change(next)
 }}>
 <option value="">全部{label}</option>{values.map(v=><option key={v} value={v}>{v}</option>)}
 </FilterSelect>)}
 <button className="scope-reset" disabled={!count} onClick={()=>change(empty)}>重置</button></div></>
}
export function scopedData(data:DashboardData|null,matches:ScopeMatch,shop:string){
 if(!data)return data;
 const pick=<T extends ScopeItem,>(r:T[])=>Array.isArray(r)?r.filter(matches):r;
 const plans=(list:(DashboardData['plans'][number]&{items?:ScopeItem[]})[])=>list?.map(p=>({...p,items:p.items&&pick(p.items.map(i=>({...i,storeId:p.storeId})))})).filter(p=>p.items?p.items.length:matches(p));
 return {...data,stores:data.stores.filter((s)=>!shop||s.name===shop),rows:pick(data.rows),aggregatedRows:pick(data.aggregatedRows),daily:pick(data.daily),stopped:pick(data.stopped),plans:plans(data.plans),localPlans:plans(data.localPlans),inactivity:{...data.inactivity,tasks:pick(data.inactivity?.tasks)}}
}
