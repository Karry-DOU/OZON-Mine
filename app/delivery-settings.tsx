'use client';
import {useEffect,useState} from 'react';
import {FeeDialog} from './price-fees';
import {deliveryKey,validMinimum} from '../lib/delivery-minimum';
import type {SkuCategoryProduct} from '../lib/sku-categories';

type Product=SkuCategoryProduct & {minimum:number|null};
const endpoint='/api/sku-categories';
async function request(body?:object){
  const response=body?await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    :await fetch(endpoint+'?delivery=1',{cache:'no-store'});
  const result=await response.json() as Product[] & {error?:string};
  if(!response.ok)throw Error(result.error||'读取补货规则失败');
  return result;
}
export function DeliverySettings({reload}:{reload:()=>void}){
  const [open,setOpen]=useState(false);
  return <><button className="button" onClick={()=>setOpen(true)}>商品补货规则</button>
    {open&&<Editor close={()=>setOpen(false)} reload={reload}/>}</>;
}
function Editor({close,reload}:{close:()=>void;reload:()=>void}){
  const [items,setItems]=useState<Product[]>([]),[query,setQuery]=useState(''),[busy,setBusy]=useState(false);
  const [message,setMessage]=useState('正在加载商品…'),[error,setError]=useState('');
  const [selected,setSelected]=useState<Product|null>(null),[value,setValue]=useState('');
  useEffect(()=>{let active=true;request().then(list=>{
    if(active){setItems(list);setMessage('');}
  }).catch(e=>{if(active){setMessage('');setError(e.message);}});return ()=>{active=false};},[]);
  const matches=items.filter(p=>[p.storeName,p.name,p.sku,p.offer].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const dirty=selected&&String(selected.minimum??'')!==value;
  async function save(){
    if(!selected||busy)return;
    const minimum=value===''?null:Number(value);
    if(!validMinimum(minimum)){setError('请填写 1 至 1000000 的整数或留空');return;}
    setBusy(true);setMessage('');setError('');
    try{
      const {storeId,clientId,offer,sku}=selected;
      await request({action:'delivery-minimum',storeId,clientId,offer,sku,minimum});
      setItems(items.map(p=>deliveryKey(p)===deliveryKey(selected)?{...p,minimum}:p));
      setSelected({...selected,minimum});setValue(String(minimum??''));setMessage('已保存');reload();
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <FeeDialog title="商品补货规则" locked={busy} onClose={close}>
    <div className="delivery-settings">
      <input type="search" placeholder="搜索店铺、品名、SKU 或货号" aria-label="搜索补货商品" value={query} onChange={e=>setQuery(e.target.value)}/>
      <div className="delivery-list">{matches.map(p=><button key={JSON.stringify([p.storeId,p.sku])} disabled={busy}
        aria-pressed={selected===p||selected?.storeId===p.storeId&&selected.sku===p.sku}
        onClick={()=>{setSelected(p);setValue(String(p.minimum??''));setMessage('');setError('')}}>
        <span>{p.name||p.offer}<small>{p.storeName} · {p.sku} · {p.offer}</small></span>
        <span>{p.minimum?p.minimum+' 件':'不限'}</span></button>)}
        {!matches.length&&!message&&!error&&<p>暂无匹配商品</p>}</div>
      {selected&&<form onSubmit={e=>{e.preventDefault();void save()}}>
        <strong>{selected.storeName} · {selected.offer}</strong>
        <label>单次单集群最低送货量（件）<input inputMode="numeric" pattern="[0-9]+" placeholder="不限" value={value} disabled={busy} onChange={e=>{setValue(e.target.value);setMessage('');setError('')}}/></label>
        <small>留空不限制。仅上调有补货需求的集群。</small>
        <button className="button primary" disabled={busy||!dirty}>{busy?'保存中…':'保存规则'}</button>
      </form>}
      {message&&<span role="status">{message}</span>}{error&&<span role="alert">{error}</span>}
    </div>
  </FeeDialog>
}
