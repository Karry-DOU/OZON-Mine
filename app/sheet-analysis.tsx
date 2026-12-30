'use client';
import {TableSkeleton} from './table-skeleton';
import {FilterSelect} from './filter-select';
import {LiquidButton} from './liquid-controls';
import {useEffect,useState} from 'react';
import {drivers,moneyLines,sheetDefaults,sheetEstimate,groupedSheetFees,tier,checkModels,type Inputs,type SheetModel,type Observation} from '../lib/sheet-profit';
import type {PriceRow} from '../lib/pricing';

const fmt=(n:number)=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
export function SheetProfitValue({price,model,hideUnit}:{hideUnit?:boolean;price:number|null;model:SheetModel}){
  const r=sheetEstimate(price,model.inputs);
  if(!price)return <span className="fee-muted">待核对价格</span>;
  return <span className={r.profit<0?'fee-loss':'fee-value'}><strong>{Number.isFinite(r.profit)?fmt(r.profit)+(hideUnit?'':' CNY'):'待补参数'}</strong><small>{Number.isFinite(r.margin)?fmt(r.margin)+'%':'—'}</small></span>;
}
function initial(row:PriceRow):Inputs{
  const values={...sheetDefaults};
  if(row.promo&&row.apiFees?.commission!=null)values[tier(row.promo)]=row.apiFees.commission;
  return values;
}
type Props={row:PriceRow;model?:SheetModel;required:number|null;onSave?:(model:SheetModel)=>Promise<void>};
export function SheetDetail({row,model,required,onSave}:Props){
  const [draft,setDraft]=useState<Inputs>(()=>model?.inputs??initial(row));
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const supported=row.promoCurrency==='RUB';
  const [expanded,setExpanded]=useState(false);
  const current=groupedSheetFees(supported?row.promo:null,draft),goal=groupedSheetFees(supported?required:null,draft);
  const a=sheetEstimate(supported?row.promo:null,draft),b=sheetEstimate(supported?required:null,draft);
  async function save(){
    setBusy(true);setError('');
    try{const [checked]=checkModels([{offer:row.offer,inputs:draft}],[row]);await onSave?.(checked);}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="sheet-detail"><h3>每发货件测算 · {row.offer}</h3>
    <p className="fee-caption">{model?'已保存原表参数。':'首次测算预填原表通用参数；如有接口佣金，仅预填当前售价档。'}{supported?'':' 此模型需要 RUB 后台售价。'}</p>
    {onSave&&<details><summary>编辑费率、物流与成本参数</summary><div className="driver-grid">{drivers.map(([k,label,unit])=><label key={k}>{label} <small>{unit}</small>
    <input aria-label={label} type="number" min="0" step="any" value={draft[k]??''} placeholder="待补" onChange={e=>{const value=e.target.value;setDraft(prev=>{const next={...prev};if(value==='')delete next[k];else next[k]=Number(value);return next;});}}/></label>)}</div>
    <LiquidButton className="button primary" disabled={!supported||busy} onClick={save}>{busy?'正在保存…':'保存原表参数'}</LiquidButton>{error&&<p role="alert" className="notice error">{error}</p>}</details>}
    <button className="text-button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'显示合并费用':'展开原表明细'}</button>
    <div className="table-scroll"><table className="fee-detail"><thead><tr><th>{expanded?'原表项目':'费用汇总'}</th><th>币种 / 单位</th><th className="num">当前售价</th><th className="num">固定目标价</th></tr></thead>
    <tbody><tr><th>后台售价</th><td>RUB</td><td className="num">{supported&&row.promo?fmt(row.promo):'—'}</td><td className="num">{supported&&required?fmt(required):'—'}</td></tr>
    {expanded?moneyLines.map(([key,label,unit,col])=>!onSave&&['stock','cost','onCost'].includes(key)?null:<tr key={key} className={key==='profit'||key==='margin'?'sheet-total':''}><th>{label} <small>{col}</small></th><td>{unit}</td><td className="num">{supported&&row.promo?fmt(a[key]):'—'}</td><td className="num">{supported&&required?fmt(b[key]):'—'}</td></tr>):
    current.map(([label,unit,value],i)=>!onSave&&label==='到仓成本消耗'?null:<tr key={label} className={label.startsWith('毛利')?'sheet-total':''}><th>{label}</th><td>{unit}</td><td className="num">{supported&&row.promo?fmt(value):'—'}</td><td className="num">{supported&&required?fmt(goal[i][2]):'—'}</td></tr>)}</tbody></table></div>
    <details className="operation-details"><summary>原表计算口径</summary><p>毛利率以退货后收入折算的人民币为分母。AK 列单列回款服务费，AL 列按 AJ 回款 ÷ 汇率计算。已设置的打包成本随采购成本计入到仓消耗。</p></details>
  </section>;
}
type Point=Observation&{rate:number;delta:number|null};
export function DiscountHistory({id,offer,at}:{id:string;offer:string;at?:string}){
  const [days,setDays]=useState('30'),[cursors,setCursors]=useState<string[]>(['']);
  const [result,setResult]=useState<{points:Point[];before:string|null}|null>(null),[error,setError]=useState('');
  const cursor=cursors[cursors.length-1];
  const key=JSON.stringify([id,offer,days,cursor,at]);
  const [prior,setPrior]=useState(key);
  if(prior!==key){setPrior(key);setResult(null);setError('')}
  useEffect(()=>{
    const ctrl=new AbortController();
    const p=new URLSearchParams({id,offer,days,before:cursor});
    fetch('/api/prices?'+p,{signal:ctrl.signal,cache:'no-store'}).then(async res=>{
      const json=await res.json() as {points:Point[];before:string|null;error?:string};if(!res.ok)throw Error(json.error||'折扣记录读取失败');
      if(!ctrl.signal.aborted)setResult(json);
    }).catch(e=>{if(!ctrl.signal.aborted)setError(e.message);});
    return ()=>ctrl.abort();
  },[id,offer,days,cursor,at]);
  return <section className="discount-history"><div className="panel-head work-filter-surface"><div><h3>折扣率变化 · {offer}</h3><p>前台价 ÷ 后台售价，每次成功同步记录一次</p></div><FilterSelect aria-label="折扣历史时段" value={days} onValueChange={nextValue=>{setDays(nextValue);setCursors(['']);}}>{[['7','近 7 天'],['30','近 30 天'],['90','近 90 天'],['0','全部时间']].map(([k,t])=><option key={k} value={k}>{t}</option>)}</FilterSelect></div>
    {error?<p role="alert" className="notice error">{error}</p>:!result?<TableSkeleton columns={5} rows={4} label="正在读取价格历史"/>:!result.points.length?<p>当前时段暂无可比较的同币种价格记录。</p>:<><div className="table-scroll"><table className="fee-detail"><thead><tr><th className="num">采样时间（北京时间）</th><th className="num">前台价格</th><th className="num">后台售价</th><th className="num">折扣率</th><th className="num">较上次（百分点）</th></tr></thead><tbody>{result.points.map(p=><tr key={p.at}><td className="num">{new Date(p.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</td><td className="num">{fmt(p.site)} {p.currency}</td><td className="num">{fmt(p.promo)} {p.currency}</td><td className="num">{fmt(p.rate)}%</td><td className="num">{p.delta===null?'—':(p.delta>0?'+':'')+fmt(p.delta)}</td></tr>)}</tbody></table></div>
    {result.points.length===1&&!cursor&&<p className="fee-caption">当前时段只有一次采样。下次同步后可比较变化。</p>}
    {(cursor||result.before)&&<div className="modal-actions"><button disabled={!cursor} onClick={()=>setCursors(c=>c.slice(0,-1))}>较新记录</button><button disabled={!result.before} onClick={()=>setCursors(c=>[...c,result.before!])}>较早记录</button></div>}</>}
  </section>;
}
