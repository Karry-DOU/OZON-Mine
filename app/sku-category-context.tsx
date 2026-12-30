'use client';

import {wasCancelled} from './request-control';
import {FilterSelect} from './filter-select';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {buildCategoryIndex,resolveSkuCategories,type SkuCategoryData,type SkuCategoryLabel,type SkuCategoryProduct} from '../lib/sku-categories';
import {subscribeToCategoryChanges} from './sku-category-events';
import './sku-category.css';

const endpoint='/api/sku-categories';
export const UNCATEGORIZED='__uncategorized__';
type Identifier=string|number|null|undefined;
type RowSkus=Identifier|readonly Identifier[];
type CategoryAction=
  |{action:'create';name:string}
  |{action:'rename';categoryId:string;name:string}
  |{action:'delete';categoryId:string;expectedCount:number;revision:number}
  |{action:'assign';categoryId:string|null;items:Pick<SkuCategoryProduct,'storeId'|'clientId'|'sku'>[]};

export class CategoryRequestError extends Error {
  status:number;
  constructor(message:string,status:number){super(message);this.status=status;}
}

type CategoryContextValue={
  data:SkuCategoryData|null;
  error:string;
  loading:boolean;
  refreshInBackground:(fresh?:boolean)=>Promise<void>;
  refresh:(fresh?:boolean)=>Promise<SkuCategoryData>;
  mutate:(action:CategoryAction)=>Promise<SkuCategoryData>;
  label:(store:Identifier,offer:Identifier,sku?:RowSkus)=>string;
  matches:(filter:string,store:Identifier,offer:Identifier,sku?:RowSkus)=>boolean;
};
const CategoryContext=createContext<CategoryContextValue|null>(null);
async function request(action?:CategoryAction,signal?:AbortSignal):Promise<SkuCategoryData>{
  const response=await fetch(endpoint,action?{
    method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)
  }:{cache:'no-store',signal});
  const payload=await response.json().catch(error=>{if(wasCancelled(error))throw error;return null}) as (Partial<SkuCategoryData>&{error?:string})|null;
  if(!response.ok)throw new CategoryRequestError(payload?.error||('分类请求失败（'+response.status+'）'),response.status);
  if(!payload||!Number.isFinite(payload.revision)||!Array.isArray(payload.products)||!Array.isArray(payload.categories)||!Array.isArray(payload.stores))
    throw new Error('分类数据格式异常，请重新读取');
  return payload as SkuCategoryData;
}

export function SkuCategoryProvider({children}:{children:ReactNode}){
  const [data,setData]=useState<SkuCategoryData|null>(null);
  const [error,setError]=useState('');
  const snapshot=useRef<SkuCategoryData|null>(null);
  const read=useRef<Promise<SkuCategoryData>|null>(null);
  const updates=useRef<ReturnType<typeof subscribeToCategoryChanges>|null>(null);
  const order=useRef(0),controller=useRef<AbortController|null>(null);
  const accept=useCallback((next:SkuCategoryData)=>{
    if(snapshot.current&&next.revision<snapshot.current.revision)return snapshot.current;
    snapshot.current=next;
    setData(next);
    setError('');
    return next;
  },[]);
  const refresh=useCallback((fresh=false)=>{
    if(read.current&&!fresh)return read.current;
    const id=++order.current;
    controller.current?.abort();
    const ac=new AbortController();controller.current=ac;
    const pending=request(undefined,ac.signal).then(next=>{
      ac.signal.throwIfAborted();
      if(id!==order.current&&(!snapshot.current||next.revision<=snapshot.current.revision))return snapshot.current??next;
      return accept(next);
    }).catch((e:unknown)=>{
      if(!wasCancelled(e)&&id===order.current){
        if(e instanceof CategoryRequestError&&(e.status===401||e.status===403)){snapshot.current=null;setData(null);}
        setError(e instanceof Error?e.message:'读取分类失败');
      }
      throw e;
    }).finally(()=>{if(read.current===pending)read.current=null;});
    read.current=pending;
    return pending;
  },[accept]);
  // refresh publishes errors to the shared category state. Passive callers
  // consume that state, while mutations still await the rejecting promise.
  const refreshInBackground=useCallback(async(fresh=false)=>{
    try{await refresh(fresh)}
    catch(error){
      if(!wasCancelled(error))console.warn('分类刷新失败，已在分类筛选器显示错误');
    }
  },[refresh]);
  useEffect(()=>{
    const update=()=>{void refreshInBackground(true);};
    const visible=()=>{if(document.visibilityState==='visible')void refreshInBackground();};
    updates.current=subscribeToCategoryChanges(update);
    document.addEventListener('visibilitychange',visible);
    void refreshInBackground();
    return ()=>{
      controller.current?.abort();read.current=null;
      updates.current?.close();
      updates.current=null;
      document.removeEventListener('visibilitychange',visible);
    };
  },[refreshInBackground]);
  const mutate=useCallback(async(action:CategoryAction)=>{
    const next=await request(action);
    ++order.current;controller.current?.abort();
    read.current=null;
    const result=accept(next);
    updates.current?.publish(next.revision);
    return result;
  },[accept]);
  const index=useMemo(()=>data?buildCategoryIndex(data):null,[data]);
  const resolved=useCallback((store:Identifier,offer:Identifier,sku?:RowSkus)=>{
    if(!index)return [];
    const storeId=String(store??''),offerId=String(offer??'');
    if(!Array.isArray(sku)||!sku.length)return resolveSkuCategories(index,storeId,offerId,String(sku??''));
    const labels=new Map<string|null,SkuCategoryLabel>();
    for(const member of sku){
      for(const c of resolveSkuCategories(index,storeId,offerId,String(member??'')))labels.set(c.id,c);
    }
    return Array.from(labels.values());
  },[index]);
  const label=useCallback((store:Identifier,offer:Identifier,sku?:RowSkus)=>{
    if(!index)return error?'读取失败':'加载中';
    return resolved(store,offer,sku).map(c=>c.name).join('、')||'未分类';
  },[index,error,resolved]);
  const matches=useCallback((filter:string,store:Identifier,offer:Identifier,sku?:RowSkus)=>{
    if(!filter)return true;
    if(!index)return false;
    return resolved(store,offer,sku).some(c=>(c.id??UNCATEGORIZED)===filter);
  },[index,resolved]);
  const value=useMemo(()=>({data,error,loading:!data&&!error,refresh,refreshInBackground,mutate,label,matches}),[data,error,refresh,refreshInBackground,mutate,label,matches]);
  return <CategoryContext.Provider value={value}>{children}</CategoryContext.Provider>;
}

export function useSkuCategories(){
  const context=useContext(CategoryContext);
  if(!context)throw new Error('缺少货号分类数据上下文');
  return context;
}

export function SkuCategoryFilter({value,onChange,disabled=false}:{value:string;onChange:(value:string)=>void;disabled?:boolean}){
  const {data,error,loading,refreshInBackground}=useSkuCategories();
  useEffect(()=>{
    if(data&&!error&&value&&value!==UNCATEGORIZED&&!data.categories.some(c=>c.id===value))onChange('');
  },[data,error,value,onChange]);
  return <span className="sku-category-filter">
    <FilterSelect aria-label="商品分类" value={value} disabled={disabled||!data} onValueChange={nextValue=>onChange(nextValue)}>
      <option value="">{loading?'正在读取分类…':'全部分类'}</option>
      <option value={UNCATEGORIZED}>未分类</option>
      {data?.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </FilterSelect>
    {error&&<button type="button" className="text-button" title={error} onClick={()=>void refreshInBackground()}>分类读取失败 · 重试</button>}
  </span>;
}
