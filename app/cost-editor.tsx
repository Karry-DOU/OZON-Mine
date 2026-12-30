'use client';
import {useEffect,useRef,useState} from 'react';
import {FeeDialog,FeeCard} from './price-fees';
import {SheetDetail} from './sheet-analysis';
import type {SkuCategoryProduct} from '../lib/sku-categories';
import {costKey,type CostEdit,type CostItem,type PastCost} from '../lib/sku-costs';
import type {FeeRecord} from '../lib/profit';
import type {SheetModel} from '../lib/sheet-profit';

export type CostLine={product:SkuCategoryProduct;cost:CostItem;skus:string[];readOnly?:boolean};
export type SaveCosts=(body:object,message:string)=>Promise<void>;
const fields=['purchase','packing'] as const;
const labels={purchase:'采购成本',packing:'打包成本'};
const amount=(value?:number|null)=>value==null?'未设置':value.toLocaleString('zh-CN',{maximumFractionDigits:6});
const localDate=(at:string)=>new Date(at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
const empty={purchase:'',packing:''};
type Props={lines:CostLine[];onSave:SaveCosts;onClose:()=>void};

function Records({line}:{line:CostLine}){
  const {product:p,cost}=line;
  const [past,setPast]=useState<PastCost[]>([]),[error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    const params=new URLSearchParams({id:p.storeId,clientId:p.clientId,offer:p.offer});
    fetch('/api/sku-costs?'+params,{signal:controller.signal,cache:'no-store'}).then(async res=>{
      const data=await res.json() as PastCost[];
      if(!res.ok)throw Error('成本历史读取失败');
      setPast(data);
    }).catch(()=>{if(!controller.signal.aborted)setError('成本历史读取失败，请重新打开');});
    return ()=>controller.abort();
  },[p.storeId,p.clientId,p.offer]);
  const current=[cost.model,cost.record].filter((v):v is FeeRecord|SheetModel=>!!v);
  return <section className="cost-records"><h3>成本记录</h3>
    {(current.length||past.length)?<div className="table-scroll"><table className="fee-detail"><thead><tr>
      <th>记录 · 北京时间</th><th>来源</th><th className="num">采购成本</th><th className="num">打包成本</th><th className="num">头程运费</th>
    </tr></thead><tbody>{[...current.map(record=>({record,at:''})),...past].map(({record,at},i)=>{
      const sheet='inputs' in record,v=sheet?record.inputs:record.overrides;
      return <tr key={i}><td>{at?localDate(at):record===(cost.model??cost.record)?'当前使用':'已保存'}</td>
        <td>{sheet?'原表 · CNY':'简版 · '+record.currency}</td>
        {[v.purchase,v.packing,v.inbound].map((n,j)=><td key={j} className="num">{amount(n)}</td>)}</tr>;
    })}</tbody></table></div>:<p className="fee-caption">暂无成本记录</p>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}

export function CostEditor({lines,onSave,onClose}:Props){
  const [draft,setDraft]=useState<Record<string,typeof empty>>({});
  const [review,setReview]=useState(false),[advanced,setAdvanced]=useState<'simple'|'sheet'|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  const {product:p,cost}=lines[0],single=lines.length===1;
  const currencies=[...new Set(lines.map(l=>l.cost.currency))];
  const count=lines.reduce((n,l)=>n+l.skus.length,0);
  const edits:CostEdit[]=[];
  let invalid='';
  for(const {product,cost:c,skus} of lines){
    const changes:CostEdit['changes']={};
    for(const key of fields){
      const value=draft[c.currency]?.[key]?.trim();
      if(!value)continue;
      if(!/^\d+(\.\d{1,2})?$/.test(value)||Number(value)>1e10)invalid=labels[key]+'须为非负数，最多两位小数';
      else if(Number(value)!==c[key])changes[key]=Number(value);
    }
    edits.push({storeId:product.storeId,clientId:product.clientId,offer:product.offer,skus,currency:c.currency,mode:c.mode,changes});
  }
  const changed=edits.filter(e=>Object.keys(e.changes).length);
  async function save(){
    if(lock.current||!review||invalid||!changed.length)return;
    lock.current=true;setBusy(true);setError('');
    try{await onSave({action:'batch',records:changed},'已更新 '+changed.reduce((n,e)=>n+e.skus.length,0)+' 个 SKU 的成本');}
    catch(e){setError((e as Error).message);}finally{lock.current=false;setBusy(false);}
  }
  const saveRecord=(action:string,records:(FeeRecord|SheetModel)[])=>onSave({action,id:p.storeId,clientId:p.clientId,records},'已保存 '+p.offer+' 的费用参数');
  if(lines[0].readOnly)return <FeeDialog title={p.storeName+' · '+p.offer+' · 成本详情'} locked={false} onClose={onClose}>
    <p>以下 SKU 共用一条成本记录，请一并勾选后批量修改。</p>
    <p className="fee-caption">{lines[0].skus.join('、')}</p>
    <Records line={lines[0]}/>
  </FeeDialog>;
  if(advanced==='simple')return <FeeCard row={cost.row} record={cost.record} target={null} required={null} onClose={()=>setAdvanced(null)} onSave={records=>saveRecord('costs',records)}/>;
  if(advanced==='sheet')return <FeeDialog title={p.storeName+' · 原表测算'} locked={busy} onClose={()=>setAdvanced(null)}>
    <SheetDetail row={cost.row} model={cost.model} required={null} onSave={async m=>{setBusy(true);try{await saveRecord('models',[m]);}finally{setBusy(false);}}}/>
  </FeeDialog>;
  return <FeeDialog title={review?'确认修改成本':single?'成本详情':'批量修改成本'} locked={busy} onClose={onClose}>
    <p className="fee-caption">{single?p.storeName+' · '+p.offer+' · SKU '+lines[0].skus.join('、'):'已选 '+count+' 个 SKU · '+new Set(lines.map(l=>l.product.storeId)).size+' 家店铺'}</p>
    {!review&&<>
      {single&&<div className="cost-overview">{[['采购成本',cost.purchase],['打包成本',cost.packing],['头程运费',cost.inbound],['总成本',cost.total]].map(([title,n])=>
        <div key={title}><span>{title}</span><strong>{n==null?(title==='总成本'?'待补参数':'未设置'):amount(Number(n))+' '+cost.currency}</strong></div>)}</div>}
      <p className="fee-caption">留空不改，填 0 清零。</p>
      {currencies.map(unit=><div key={unit} className="cost-inputs">{fields.map(key=><label key={key}>{labels[key]} · {unit}
        <input aria-label={labels[key]+' '+unit} inputMode="decimal" placeholder="保持原值" value={draft[unit]?.[key]??''}
          onChange={e=>{setDraft({...draft,[unit]:{...(draft[unit]??empty),[key]:e.target.value}});setError('');}}/></label>)}</div>)}
    </>}
    {(review||!single)&&<div className="table-scroll cost-grid"><table className="fee-detail"><thead><tr>
      <th>店铺</th><th>货号 / SKU</th>{fields.map(k=><th key={k} className="num">{labels[k]}</th>)}
    </tr></thead><tbody>{edits.map((e,i)=><tr key={costKey(e.storeId,e.clientId,e.offer)}>
      <td>{lines[i].product.storeName}</td><td>{e.offer}<small>SKU {e.skus.join('、')}</small></td>
      {fields.map(k=><td key={k} className="num">{e.changes[k]!=null?<><small>{amount(lines[i].cost[k])} →</small><strong>{amount(e.changes[k])} {e.currency}</strong></>:review?'保持原值':lines[i].cost[k]==null?'未设置':amount(lines[i].cost[k])+' '+e.currency}</td>)}
    </tr>)}</tbody></table></div>}
    {(invalid||error)&&<p className="notice error" role="alert">{invalid||error}</p>}
    {review&&<p className="fee-caption">仅保存工作台成本，不会向 Ozon 提交改价。</p>}
    <div className="modal-actions"><button className="button" disabled={busy} onClick={()=>review?setReview(false):onClose()}>{review?'返回修改':'取消'}</button>
      <button className="button primary" disabled={busy||!!invalid||!changed.length} onClick={()=>review?void save():setReview(true)}>{busy?'保存中…':review?'确认保存':'预览修改'}</button>
    </div>
    {single&&!review&&<>
      <Records line={lines[0]}/>
      <div className="cost-more">
        <button className="text-button" onClick={()=>setAdvanced('simple')}>简版费用{cost.model?'（未启用）':''}</button>
        {cost.row.promoCurrency==='RUB'&&<button className="text-button" onClick={()=>setAdvanced('sheet')}>{cost.model?'编辑原表参数':'使用原表测算'}</button>}
      </div>
      <p className="fee-caption">{cost.model?'总成本按原表 AO 列计算，含到仓成本消耗和税费准备金。':'总成本为当前促销价下的单件扣费合计。缺少必要费用时显示待补参数。'}</p>
    </>}
  </FeeDialog>;
}
