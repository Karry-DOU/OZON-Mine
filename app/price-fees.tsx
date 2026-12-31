'use client';
import {LiquidButton} from './liquid-controls';
import {X} from 'lucide-react';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {amountsFor,estimate,feeNumber,fees,type Amounts,type FeeRecord} from '../lib/profit';
import type {PriceRow} from '../lib/pricing';

const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2});
const amount=(n:number|null|undefined)=>n==null?'—':fmt(n);
export function ProfitValue({price,values,unit,empty,hideUnit}:{hideUnit?:boolean;price:number|null;values:Amounts;unit:string;empty:string}){
  if(!price||!unit)return <span className="fee-muted">{empty}</span>;
  const {profit,margin}=estimate(price,values);
  if(profit===null||margin===null)return <span className="fee-muted missing-fees">待补费用</span>;
  return <span className={profit<0?'fee-loss':'fee-value'}><strong>{fmt(profit)}{!hideUnit&&' '+unit}</strong><small>{fmt(margin)}%</small></span>;
}
export function FeeDialog({title,onClose,locked,children}:{title:string;onClose:()=>void;locked:boolean;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close();},[]);
  return <dialog ref={ref} className="modal fee-dialog" aria-label={title} onCancel={e=>{e.preventDefault();if(!locked)onClose();}}>
    <div className="modal-head"><h2>{title}</h2><button className="fee-close" type="button" aria-label="关闭" disabled={locked} onClick={onClose}><X size={18} aria-hidden="true" /></button></div>{children}
  </dialog>;
}
type CardProps={row:PriceRow;record?:FeeRecord;required:number|null;target:number|null;onClose:()=>void;onSave:(updates:FeeRecord[])=>Promise<void>};
export function SimpleSummary({row,record,required}:Pick<CardProps,'row'|'record'|'required'>){
  const values=amountsFor(row,record);
  const groups=[
    ['佣金与支付手续费',['commission','acquiring']],
    ['物流与末端配送',['transport','delivery']],
    ['其他单件费用',['other']],
  ] as const;
  function subtotal(price:number|null,keys:readonly (keyof Amounts)[]){
    if(!price)return '—';
    const {charges}=estimate(price,values);
    if(keys.some(k=>charges[k]==null))return '待填写';
    return fmt(keys.reduce((sum,k)=>sum+charges[k]!,0));
  }
  return <section><h3>单件费用 · {row.promoCurrency}</h3>
    <div className="table-scroll"><table className="fee-detail"><thead><tr><th>费用汇总</th><th className="num">当前售价</th><th className="num">固定目标价</th></tr></thead>
      <tbody>{groups.map(([label,keys])=><tr key={label}><th>{label}</th><td className="num">{subtotal(row.promo,keys)}</td><td className="num">{subtotal(required,keys)}</td></tr>)}
      <tr className="sheet-total"><th>毛利 / 毛利率</th>{[row.promo,required].map((price,i)=><td key={i} className="num"><ProfitValue price={price} unit={row.promoCurrency} values={values} empty="—"/></td>)}</tr></tbody></table></div>
  </section>;
}
export function FeeCard({row,record,required,target,onClose,onSave}:CardProps){
  const [original]=useState<Amounts>(()=>record?.currency===row.promoCurrency?record.overrides:{});
  const [draft,setDraft]=useState<Record<string,string>>(()=>Object.fromEntries(fees.map(({key})=>[key,original[key]?.toString()??''])));
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const overrides:Amounts={},patch:Amounts={};
  let invalid='';
  for(const {key} of fees){
    const raw=draft[key].trim();
    try{
      const value=raw===''?null:feeNumber(Number(raw),key);
      overrides[key]=value;
      if((original[key]??null)!==value)patch[key]=value;
    }catch(e){invalid=(e as Error).message;}
  }
  const values=amountsFor(row,{offer:row.offer,currency:row.promoCurrency,overrides});
  const current=estimate(row.promo,values),goal=estimate(required,values);
  async function save(){
    setError('');setBusy(true);
    try{await onSave([{offer:row.offer,currency:row.promoCurrency,overrides:patch}]);onClose();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <FeeDialog title={row.offer+' · 单件扣费明细'} locked={busy} onClose={onClose}>
    <details className="operation-details"><summary>税前毛利口径</summary><p>固定费用按件计入，佣金按促销价计算。费用币种为 {row.promoCurrency||'待同步'}。</p></details>
    <div className="fee-comparison">{[{label:'当前估算毛利',price:row.promo,site:row.site},{label:'目标估算毛利',price:required,site:target}].map(s=><div key={s.label}><span>{s.label}</span>{invalid?<strong>请核对费用</strong>:<ProfitValue price={s.price} unit={row.promoCurrency} values={values} empty={s.site?'待同步价格':'待设置价格'}/>}<small>网站价 {amount(s.site)} {row.siteCurrency}</small></div>)}</div>
    <div className="table-scroll"><table className="fee-detail"><thead><tr><th>每件费用</th><th className="num">手填值</th><th className="num">当前扣费</th><th className="num">目标扣费</th></tr></thead>
    <tbody><tr><th>卖家促销价</th><td>计入收入</td><td className="num">{amount(row.promo)}</td><td className="num">{amount(required)}</td></tr>
    {fees.map(({key,label})=><tr key={key}><th>{label}{key==='commission'?' (%)':''}<small>{draft[key]?'手动设置':row.apiFees?.[key]!=null?'Ozon FBO 参考值':key==='packing'?'未设置 · 不计费':'待填写'}</small></th>
    <td className="num"><input aria-label={label} type="number" min="0" max={key==='commission'?100:1e10} step="0.01" value={draft[key]} placeholder={String(row.apiFees?.[key]??'待填')} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></td>
    <td className="num">{invalid?'—':amount(current.charges[key])}</td><td className="num">{invalid||required===null?'—':amount(goal.charges[key])}</td></tr>)}
    <tr><th>费用合计</th><td></td><td className="num">{invalid?'—':amount(current.total)}</td><td className="num">{invalid||required===null?'—':amount(goal.total)}</td></tr></tbody></table></div>
    <p className="fee-caption">请填写采购、头程及其他费用，无费用填 0。其余项目留空沿用接口值。</p>
    <details className="operation-details"><summary>接口费用取值</summary><p>正向物流默认取接口上限，支付手续费默认沿用当前单件金额。</p></details>
    {(error||invalid)&&<p className="notice error" role="alert">{error||invalid}</p>}
    <div className="modal-actions"><LiquidButton className="button" disabled={busy} onClick={onClose}>关闭</LiquidButton><LiquidButton className="button primary" disabled={busy||!!invalid||!row.promoCurrency||!Object.keys(patch).length} onClick={save}>{busy?'保存中…':'保存费用'}</LiquidButton></div>
  </FeeDialog>;
}
