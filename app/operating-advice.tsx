'use client';
import type {StoreStatus} from '../lib/inventory-types';
import {useSkuCategories} from './sku-category-context';
import {useState} from 'react';
const time=(s:string)=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
export function OperatingAdvice({stores,category}:{stores:StoreStatus[];category:string}){
  const categories=useSkuCategories();
  const [all,setAll]=useState(false);
  const reports=stores.filter(s=>s.enabled);
  const rows=reports.flatMap(s=>(s.advice?.rows??[]).map((r)=>({...r,shop:s})))
    .filter(r=>categories.matches(category,r.shop.id,r.offer,r.sku))
    .sort((a,b)=>b.priority-a.priority||b.gap-a.gap||b.y-a.y);
  const failed=reports.filter(s=>Object.entries(s.health).some(([k,v])=>k.endsWith('Error')&&v)).length;
  return <section className="panel ops-day"><div className="panel-head"><h2>昨日运营建议</h2><span className="advice-number">{rows.length} 条建议</span></div>
    <details className="advice-sync"><summary>{reports.length} 家店铺 · 查看同步详情{failed>0&&<span className="advice-failure"> · {failed} 家同步异常</span>}</summary><div className="advice-shops">
    {reports.map(s=><div className="ops-shop" key={s.id}><strong>{s.name}</strong> · {s.adviceDay}（{s.timezone}）
      <small>库存与销量最近完整同步（北京时间） {s.health.lastSuccessAt?time(s.health.lastSuccessAt):'尚无完整成功记录'}</small>
      {s.priorWindows?.map((w)=><small key={w.label}>{w.label}销量保留上次成功窗口（UTC）：{w.start} 至 {w.end}，结束时间不含。</small>)}
      {Object.entries(s.health).filter(([k,v])=>k.endsWith('Error')&&v).map(([k,v])=><small role="alert" key={k}>同步失败 · {String(v)}</small>)}
      {s.advice&&<small>已生成于 {time(s.advice.at)} · 基准从 {s.advice.first} 起的 7 个完整自然日</small>}
      {!s.advice?<small>等待昨日完整订单同步。请查看店铺同步状态。</small>:!s.advice.rows.length?<small>昨日及此前 7 天未查到有效 FBO 销量。请核对店铺订单与履约模式。</small>:null}
    </div>)}</div></details>
    {rows.length>0&&<><p className="advice-intro">对比前 7 天 FBO 日均销量</p>
      <div className="table-scroll"><table><thead><tr>{['店铺 / 商品','分类','昨日表现','建议动作','接下来观察'].map(s=><th key={s}>{s}</th>)}</tr></thead><tbody>
      {(all?rows:rows.slice(0,8)).map(r=><tr key={JSON.stringify([r.shop.id,r.offer,r.sku])}><td><b>{r.shop.name}</b><small>SKU {r.sku||'未返回，请核对商品映射'}</small><small>货号 {r.offer}</small></td><td>{categories.label(r.shop.id,r.offer,r.sku)}</td>
      <td>{r.shop.advice?.day} 售出 {r.y} 件<small>前 7 天日均 {Number(r.avg.toFixed(2))} 件 · {r.y>r.avg?'高于':r.y<r.avg?'低于':'持平于'}基准</small>
      <small>{r.units===null?'缺少可售库存，请核对库存快照':'生成建议时该货号可售 '+r.units+' 件'}</small></td>
      <td>{r.action}</td><td>{r.watch}</td></tr>)}</tbody></table></div>{rows.length>8&&<button className="text-button" onClick={()=>setAll(!all)}>{all?'收起':'查看全部 '+rows.length+' 条建议'}</button>}</>}
  </section>;
}
