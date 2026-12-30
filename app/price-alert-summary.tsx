'use client';

import {IssueFold} from "./issue-fold";
import {useMemo, useState, type FormEvent} from 'react';
import {TriangleAlert, Bell} from 'lucide-react';
import {useSkuCategories} from './sku-category-context';
import {PromoPrice} from './promo-price';
import {priceAlertSummary, validAlertPercent, type PriceRow} from '../lib/pricing';


type Props = {
  store: string;
  storeId: string;
  rows: PriceRow[];
  targets: {offer:string; amount:number; currency:string}[];
  percent: number;
  ready: boolean;
  onSave: (percent:number)=>Promise<void>;
  onOffer: (offer:string)=>void;
};
const format = new Intl.NumberFormat('zh-CN', {maximumFractionDigits:2});
const pageSize = 12;

export function PriceAlertSummary({store, storeId, rows, targets, percent, ready, onSave, onOffer}:Props) {
  const categories=useSkuCategories();
  const {alerts,comparable} = useMemo(()=>priceAlertSummary(rows, targets, percent),[rows,targets,percent]);
  const [draft,setDraft] = useState<string|null>(null);
  const [saving,setSaving] = useState(false);
  const [feedback,setFeedback] = useState('');
  const [page,setPage] = useState(0);
  const last = Math.max(0,Math.ceil(alerts.length/pageSize)-1);
  const index = Math.min(page,last);
  const urgent = alerts.length>0;
  const Icon = urgent?TriangleAlert:Bell;
  async function submit(e:FormEvent) {
    e.preventDefault();
    const value = Number(draft);
    if (!validAlertPercent(value)) {setFeedback('请输入 0.01 到 100 之间的百分比，最多两位小数');return;}
    setSaving(true);
    try {
      await onSave(value);
      setDraft(null);setPage(0);setFeedback('阈值已保存');
    } catch(error) {
      setFeedback(error instanceof Error?error.message:'保存失败，请重试');
    } finally {setSaving(false);}
  }

  return <IssueFold label={"价格偏差 · "+alerts.length} plain={!urgent}><section aria-label="价格偏差汇总提醒" className={'price-alert-summary'+(urgent?' triggered':'')}>
    <header>
      <div className="pa-heading"><Icon size={22} aria-hidden="true"/><div>
        <h2 aria-live="polite">{urgent?'价格警报 · '+alerts.length+' 个货号偏差达到 '+percent+'%':'价格偏差监控'}</h2>
        <p>{store} · {ready
          ? comparable===0?'暂无可比较货号，请检查已保存目标价、促销价和币种'
          : '已比较 '+comparable+' 个货号'+(urgent?'':'，均低于 '+percent+'%')+(rows.length>comparable?' · '+(rows.length-comparable)+' 个暂无法比较':'')
          :'等待价格快照'}</p>
      </div></div>
      <form onSubmit={submit}>
        <label>警报阈值 <span><input aria-label="价格警报阈值" type="number" min="0.01" max="100" step="0.01" required disabled={saving}
          value={draft??String(percent)} onChange={e=>{setDraft(e.target.value);setFeedback('');}}/> %</span></label>
        <button type="submit" disabled={saving||draft===null||Number(draft)===percent}>{saving?'保存中':'保存'}</button>
        {feedback&&<small role="status">{feedback}</small>}
      </form>
    </header>
    <details className="operation-details"><summary>预警规则</summary><p>按已保存的目标价计算。所需促销价相对当前促销价的偏差达到阈值时提醒。</p></details>
    {urgent&&<details><summary>查看 {alerts.length} 个预警货号 · 最大偏差 {format.format(Math.abs(alerts[0].deviation))}%</summary>
      <div className="table-scroll"><table><thead><tr><th>货号</th><th>分类</th><th className="num">当前促销价</th><th className="num">所需促销价</th><th className="num">偏差</th></tr></thead>
      <tbody>{alerts.slice(index*pageSize,(index+1)*pageSize).map(a=><tr key={a.offer}>
        <td><button className="fee-offer" onClick={()=>onOffer(a.offer)}>{a.offer}</button></td><td>{categories.label(storeId,a.offer)}</td>
        <td className="num">{format.format(a.current)} {a.currency}</td><td className="num"><PromoPrice current={a.current} required={a.required} currency={a.currency}/></td>
        <td className="num"><strong>{a.deviation>0?'+':''}{format.format(a.deviation)}%</strong></td>
      </tr>)}</tbody></table></div>
      {last>0&&<div className="table-foot"><button disabled={index===0} onClick={()=>setPage(index-1)}>上一页</button><span>{index+1} / {last+1}</span><button disabled={index===last} onClick={()=>setPage(index+1)}>下一页</button></div>}
    </details>}
  </section></IssueFold>;
}
