'use client';
import {TableSkeleton} from './table-skeleton';
import {useEffect,useState} from 'react';
import {FilterSelect} from './filter-select';
import {FeeDialog} from './price-fees';
import {deliveryKey,validMinimum} from '../lib/delivery-minimum';
import type {SkuCategoryProduct} from '../lib/sku-categories';

type Product=Pick<SkuCategoryProduct,'storeId'|'clientId'|'storeName'|'sku'|'offer'> & {minimum:number|null};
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
  const [store,setStore]=useState(''),[rule,setRule]=useState('');
  const [loading,setLoading]=useState(true);
  const [message,setMessage]=useState(''),[error,setError]=useState('');
  const [selected,setSelected]=useState<Product|null>(null),[value,setValue]=useState('');
  useEffect(()=>{let active=true;request().then(list=>{
    if(active)setItems(list);
  }).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return ()=>{active=false};},[]);
  const stores=new Map(items.map(p=>[p.storeId,p.storeName]));
  const terms=query.toLowerCase().trim().split(/\s+/);
  const matches=items.filter(p=>{
    if(store&&p.storeId!==store)return false;
    if(rule&&(rule==='set')!==(p.minimum!=null))return false;
    const text=[p.sku,p.storeName,p.offer].join(' ').toLowerCase();
    return terms.every(term=>text.includes(term));
  });
  function filter(set:(value:string)=>void,next:string){
    set(next);setSelected(null);setMessage('');if(items.length)setError('');
  }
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
      setSelected(rule&&(rule==='set')!==(minimum!=null)?null:{...selected,minimum});setValue(String(minimum??''));setMessage('已保存');reload();
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <FeeDialog title="商品补货规则" locked={busy} onClose={close}>
    <div className="delivery-settings">
      <div className="delivery-filters">
        <input type="search" placeholder="搜索 SKU、店铺或货号" aria-label="搜索补货商品" disabled={busy} value={query} onChange={e=>filter(setQuery,e.target.value)}/>
        <FilterSelect aria-label="筛选店铺" disabled={busy} value={store} onValueChange={v=>filter(setStore,v)}>
          <option value="">全部店铺</option>
          {[...stores].map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </FilterSelect>
        <FilterSelect aria-label="筛选补货规则" disabled={busy} value={rule} onValueChange={v=>filter(setRule,v)}>
          <option value="">全部规则</option><option value="set">已设置</option><option value="none">不限</option>
        </FilterSelect>
        <button className="text-button" disabled={busy||!(query||store||rule)} onClick={()=>{filter(setQuery,'');setRule('');setStore('')}}>重置</button>
      </div>
      {loading?<TableSkeleton columns={4} rows={5} label="正在加载商品"/>:<div className="delivery-list">
        <div className="delivery-head"><span>SKU ({matches.length})</span><span>店铺</span><span>货号</span><span>最低送货量</span></div>
        {matches.map(p=><button key={JSON.stringify([p.storeId,p.sku])} disabled={busy}
        aria-pressed={selected===p||selected?.storeId===p.storeId&&selected.sku===p.sku}
        onClick={()=>{setSelected(p);setValue(String(p.minimum??''));setMessage('');setError('')}}>
        <span>{p.sku}</span><span>{p.storeName}</span><span>{p.offer}</span>
        <span>{p.minimum?p.minimum+' 件':'不限'}</span></button>)}
        {!matches.length&&!message&&!error&&<p>暂无匹配商品</p>}</div>}
      {selected&&<form onSubmit={e=>{e.preventDefault();void save()}}>
        <strong>{selected.sku} · {selected.storeName} · {selected.offer}</strong>
        <label>单次单集群最低送货量（件）<input inputMode="numeric" pattern="[0-9]+" placeholder="不限" value={value} disabled={busy} onChange={e=>{setValue(e.target.value);setMessage('');setError('')}}/></label>
        <small>留空不限制。仅上调有补货需求的集群。</small>
        <button className="button primary" disabled={busy||!dirty}>{busy?'保存中…':'保存规则'}</button>
      </form>}
      {message&&<span role="status">{message}</span>}{error&&<span role="alert">{error}</span>}
    </div>
  </FeeDialog>
}
