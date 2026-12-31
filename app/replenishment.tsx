'use client';
import {X} from 'lucide-react';
import {tableValue} from './table-value';
import {TableSkeleton,PanelSkeleton} from './table-skeleton';
import type {DashboardData,InventoryRow} from '../lib/inventory-types';
import {FilterSelect} from './filter-select';
import {FilterDate} from './filter-date';
import {SkuCategoryFilter, useSkuCategories} from './sku-category-context';
import {LiquidButton} from './liquid-controls';
import {clusterLabel} from '../lib/cluster-label';
import {useState} from 'react';
import {BulkImport} from './operations';
import {FboSupplies} from './fbo-supplies';
import {Plan, pending, moscowDay, shiftDay,inboundTotals,inboundKind,deduction} from '../lib/replenishment';
import {PlanStatusDialog,planStatusKey,statusLabel,statusSource,usePlanStatusAccess} from './plan-status-editor';
const n=(v:number|null|undefined,d=0)=>v==null?'—':v.toLocaleString('zh-CN',{maximumFractionDigits:d});

export function PlanForm({row,plan,onSaved,onClose}:{row?:InventoryRow;plan?:Plan;onSaved:()=>Promise<void>;onClose:()=>void}) {
  const [draft,setDraft]=useState<Omit<Plan,'createdAt'|'updatedAt'|'quantity'|'status'>&{quantity:number|'';status:string}>(()=>plan?{...plan}:{id:crypto.randomUUID(),version:0,storeId:row!.storeId,storeName:row!.store,offer:row!.offer,cluster:row!.cluster,quantity:row!.quantity&&row!.quantity>0?row!.quantity:'',received:0,eta:shiftDay(moscowDay(),row!.rule.lead),status:'arranged',note:''});
  const [error,setError]=useState(''),[saving,setSaving]=useState(false),[receiptConfirmed,setReceiptConfirmed]=useState(false);
  const receiptChanged=draft.received>(plan?.received||0);
  const completesReceipt=!!plan&&draft.received>0&&draft.received===draft.quantity&&(receiptChanged||draft.quantity!==plan.quantity);
  const needsReceiptCheck=receiptChanged||completesReceipt;
  async function save(e:React.FormEvent) {
    e.preventDefault(); if(saving)return;
    if(needsReceiptCheck&&!receiptConfirmed){setError('请先核对 Ozon 可售库存，再确认入库记录。');return;}
    setSaving(true);setError('');
    try {
      const status=plan?(completesReceipt?'received':plan.baseStatus??plan.status):draft.status;
      const r=await fetch('/api/plans',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...draft,status,receiptConfirmed})});
      const result=await r.json() as {error?:string};if(!r.ok)throw new Error(result.error||'保存失败');
      await onSaved();onClose();
    }catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}finally{setSaving(false);}
  }
  return <div className="modal-backdrop" onClick={()=>{if(!saving)onClose();}}><section className="modal" role="dialog" aria-modal="true" aria-label="补货计划" onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>{plan?'更新补货计划':'安排补货'}</h2><button disabled={saving} onClick={onClose} aria-label="关闭补货计划"><X size={18} aria-hidden="true" /></button></div><p className="plan-context">{draft.storeName} · {clusterLabel(draft.cluster)}<br/><b>{draft.offer}</b></p><form onSubmit={save}><div className="form-grid"><label>计划数量（件）<input required type="number" min="1" max="1000000" step="1" value={draft.quantity} onChange={e=>{setReceiptConfirmed(false);setDraft({...draft,quantity:Number(e.target.value)});}}/></label><label>预计到货日（莫斯科日期）<FilterDate required label="预计到货日" value={draft.eta} onValueChange={nextValue=>setDraft({...draft,eta:nextValue})}/></label>{plan?<label>计划状态<span>{statusLabel[plan.status]} · {statusSource(plan)}</span></label>:<label>状态<select value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}>{Object.entries(statusLabel).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}<label>累计已入库（件）<input required type="number" min={plan?.received||0} max={draft.quantity} step="1" value={draft.received} onChange={e=>{setReceiptConfirmed(false);setDraft({...draft,received:Number(e.target.value)});}}/></label><label className="full">备注 / 发货批次<input maxLength={300} value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})} placeholder="可记录采购单、批次和物流说明"/></label>{needsReceiptCheck&&<label className="checkbox full"><input type="checkbox" checked={receiptConfirmed} onChange={e=>setReceiptConfirmed(e.target.checked)}/>已核对 Ozon 库存中包含本次确认入库数量</label>}</div><details className="operation-details"><summary>计划如何抵扣补货量</summary><p>未忽略的剩余件数全部抵扣，预计到货日用于预测缺货时间。</p></details>{error&&<p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><LiquidButton type="button" disabled={saving} className="button" onClick={onClose}>取消</LiquidButton><LiquidButton className="button primary" disabled={saving}>{saving?'保存中…':'保存计划'}</LiquidButton></div></form></section></div>;
}

export function PlansPanel({data,onRefresh,onDetail,category,setCategory}:{category:string;setCategory:(value:string)=>void;data:DashboardData|null;onRefresh:()=>Promise<void>;onDetail:(row:InventoryRow)=>void}) {
  const categories=useSkuCategories();
  const access=usePlanStatusAccess();
  const [state,setState]=useState('active');
  const [edit,setEdit]=useState<Plan|null>(null),[importing,setImporting]=useState(false);
  const [statusPlan,setStatusPlan]=useState<Plan|null>(null),[message,setMessage]=useState('');
  const [changing,setChanging]=useState(''),[deductionError,setDeductionError]=useState('');
  async function toggleDeduction(plan:Plan){
    if(changing||!access.canEdit(plan))return;
    setChanging(planStatusKey(plan));setMessage('');setDeductionError('');
    try{
      const r=await fetch('/api/plans/status',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'deduction',storeId:plan.storeId,clientId:plan.statusStoreClientId,
          id:plan.statusKey??plan.id,revision:plan.deductionRevision??0,ignored:!plan.ignored})});
      if(!r.ok){
        const body=await r.json() as {error?:string};
        if(r.status===409)await onRefresh();
        throw Error(body.error||'抵扣设置未保存');
      }
      await onRefresh();
      setMessage(plan.offer+' · '+(plan.ignored?'已恢复抵扣':'已忽略抵扣')+'，建议量已重算');
    }catch(e){setDeductionError(e instanceof Error?e.message:'抵扣设置未更新，请刷新核对')}
    finally{setChanging('')}
  }
  function deductionControl(p:Plan){
    if(!pending(p))return null;
    const action=p.ignored?'恢复抵扣':'忽略抵扣';
    return <div className="deduction-control" key={p.id}>
      {p.ignored&&<span className="deduction-tag">已忽略</span>}
      {access.canEdit(p)&&<button type="button" className="text-button" disabled={!!changing}
        aria-label={action+' · '+p.offer+' · '+clusterLabel(p.cluster)+' · '+(inboundKind(p)==='transit'?'在途':'申请中')}
        onClick={()=>void toggleDeduction(p)}>{changing===planStatusKey(p)?'保存中…':action}</button>}
    </div>;
  }
  const [saved,setSaved]=useState(new Map<string,Plan>());
  // Retain the committed status if a dashboard request started before the edit.
  // A later server response at the same revision can already contain newer sync fields.
  function applySaved(plan:Plan):Plan{
    const change=saved.get(planStatusKey(plan));
    if(!change||(change.statusRevision??0)<=(plan.statusRevision??0))return plan;
    return {...plan,status:change.status,statusMode:change.statusMode,statusRevision:change.statusRevision,syncedStatus:change.syncedStatus};
  }
  function statusChanged(plan:Plan){
    setSaved(previous=>new Map(previous).set(planStatusKey(plan),plan));
    setMessage(plan.offer+' · '+statusLabel[plan.status]+' · '+statusSource(plan));
    void onRefresh().catch(()=>setMessage('状态已保存，重新读取计划失败，请刷新页面'));
  }
  const plans:Plan[]=(data?.plans||[]).map(applySaved);
  const local:Plan[]=(data?.localPlans||[]).map(applySaved);
  const inventory=new Map<string,InventoryRow>((data?.rows||[]).map((r)=>[r.id,r]));
  const inCategory=(p:Plan)=>categories.matches(category,p.storeId,p.offer,p.skus);
  const active=plans.filter(p=>pending(p)>0&&inCategory(p));
  const totals=inboundTotals(active);
  const selected=(state==='local'?local:plans.filter(p=>state==='all'||state==='active'&&pending(p)>0||state===p.status)).filter(inCategory);
  return <><section className="panel plan-panel"><div className="panel-head">
    <div><h2>补货计划 <span className="count">{active.length} 项待入库</span></h2>
      <p className="muted-text">在途 {n(totals.transitPending)} · 申请中 {n(totals.requestedPending)} · 抵扣合计 {n(totals.plannedInbound)} 件</p></div>
    <LiquidButton className="button primary" onClick={()=>setImporting(true)}>批量导入在途</LiquidButton>
  </div>
  <div className="table-controls work-filter-surface">
    <SkuCategoryFilter value={category} onChange={setCategory}/>
    <FilterSelect aria-label="计划状态筛选" value={state} onValueChange={nextValue=>setState(nextValue)}>
      <option value="active">待入库</option><option value="all">全部记录</option><option value="local">本地登记原始记录</option>
      {Object.entries(statusLabel).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </FilterSelect>
  </div>
  <details className="plan-logic"><summary>入库与抵扣规则</summary><div className="notice neutral">在途、申请中的未入库数量均抵扣，日期只影响到货预测。同店、同货号、同集群、同类型先计 FBO 明细，库存 API 只补超出明细的数量。忽略仅改变建议量，保留实际件数、供货状态和入库进度。</div></details>
  {deductionError&&<p role="alert" className="notice error">{deductionError}</p>}
  {message&&<p className="notice neutral" role="status">{message}</p>}
  {access.loading?<PanelSkeleton lines={1} label="正在核对状态编辑权限，可先查看计划"/>
    :access.error?<p className="notice error" role="alert">状态编辑权限读取失败 <button type="button" className="text-button" onClick={access.retry}>重试</button></p>
    :!access.hasEditScope&&<p className="muted-text">当前账号{access.viewerEmail?'（'+access.viewerEmail+'）':''}只读，没有补货计划状态编辑权限。</p>}
  {!data?<TableSkeleton columns={9} rows={8} label="正在读取补货计划"/>:
  <div className="table-scroll wb-table-scroll"><table className="wb-table wb-freeze-1"><thead><tr><th>货号 / 店铺</th><th>分类</th><th>集群</th><th className="num">预计到货</th><th className="num">计划 / 已入库 / 剩余</th><th>抵扣类型 / 件数</th><th>状态</th><th>备注</th><th>操作</th></tr></thead><tbody>
  {selected.map(p=>{
    const row=inventory.get(JSON.stringify([p.storeId,p.cluster,p.offer]));
    const linked=p.source!=='stock'&&Boolean(p.statusStoreClientId),canEdit=access.canEdit(p);
    const hasProgress=!p.source&&pending({...p,status:p.baseStatus??p.status})>0;
    return <tr key={p.id}>
      <td><b>{p.offer}</b><small>{p.storeName}</small></td><td>{categories.label(p.storeId,p.offer,p.skus)}</td>
      <td>{row?<button className="fee-offer" title="查看此货号的集群库存与补货提醒" onClick={()=>onDetail(row)}>{clusterLabel(p.cluster)}</button>:clusterLabel(p.cluster)}</td>
      <td className="num">{p.eta||'待预约'}{pending(p)>0&&p.eta&&p.eta<moscowDay()&&<small className="orange-text">预计日期已过</small>}</td>
      <td className="num">{n(p.quantity)} / {n(p.received)} / {n(pending(p))}</td>
      <td>{state==='local'?'原始记录':pending(p)>0?<><b>{inboundKind(p)==='transit'?'在途':'申请中'} · {n(deduction(p))}</b>
        {deductionControl(p)}</>:'—'}</td>
      <td>{p.source==='stock'?<b>库存 API</b>:linked?<button type="button" className="plan-status-button" aria-haspopup="dialog" aria-label={(canEdit?'修改 ':'查看 ')+p.offer+' 的状态（'+statusLabel[p.status]+'）'} onClick={()=>setStatusPlan(p)}>
        <b>{statusLabel[p.status]}</b><span>{canEdit?'修改状态':'查看状态'}</span>
      </button>:<><b>{statusLabel[p.status]}</b><small>只读 · 未关联店铺</small></>}
        <small className="plan-status-source">{p.source==='stock'?'按货号与集群':statusSource(p)}</small>
        {p.sourceUnavailable&&<small>本次同步未提供该计划</small>}</td>
      <td><small title={p.note}>{tableValue(p.note)}</small>{p.externalBatch&&<small title={p.externalBatch}>批次：{p.externalBatch}</small>}</td>
      <td>{hasProgress&&<LiquidButton className="button small" onClick={()=>setEdit(p)}>更新进度</LiquidButton>}
        {linked&&(p.statusRevision??0)>0&&<button type="button" className="text-button" onClick={()=>setStatusPlan(p)}>变更记录</button>}
        {!hasProgress&&!(p.statusRevision??0)&&<span className="muted-text">{p.source==='fbo'?'Ozon FBO':p.source==='stock'?'库存汇总':'已归档'}</span>}</td>
    </tr>;
  })}</tbody></table></div>}
  {data&&!selected.length&&<div className="empty"><h3>暂无匹配的补货计划</h3></div>}</section>
  <FboSupplies stores={data?.stores||[]} plans={local} apiPlans={plans.filter(p=>p.source==='fbo'&&pending(p)>0)} renderControl={deductionControl} onRefresh={onRefresh}/>
  {importing&&<BulkImport data={data} onRefresh={onRefresh} onClose={()=>setImporting(false)}/>}
  {edit&&<PlanForm plan={edit} onSaved={onRefresh} onClose={()=>setEdit(null)}/>}
  {statusPlan&&<PlanStatusDialog key={planStatusKey(statusPlan)} plan={statusPlan} onChanged={statusChanged} onClose={()=>setStatusPlan(null)}/>}
  </>;
}

function LinkedPlans({row}:{row:InventoryRow}){
  const plans=(row.plans as Plan[]||[]).filter(p=>pending(p)>0);
  if(!plans.length)return null;
  return <section><h3>关联补货计划 · 抵扣合计 {n(row.plannedInbound)} 件</h3>
    <div className="table-scroll"><table><thead><tr><th>送仓编号 / 来源</th><th>集群</th><th className="num">预计到货</th><th className="num">剩余件数</th><th>类型 / 抵扣</th></tr></thead>
    <tbody>{plans.map(p=><tr key={p.id}><td>{p.externalBatch||'—'}<small>{p.source==='fbo'?'Ozon FBO':p.source==='stock'?'库存 API':'本地登记'}</small></td>
    <td>{clusterLabel(p.cluster)}</td><td className="num">{p.eta||'待预约'}</td><td className="num">{n(pending(p))}</td><td>{inboundKind(p)==='transit'?'在途':'申请中'} · {p.ignored?'已忽略':n(deduction(p))}</td></tr>)}</tbody></table></div></section>;
}

export function ForecastDetail({row,onArrange}:{row:InventoryRow;onArrange:()=>void}) {
  const demand=row.demand;
  return <div className="forecast-detail"><LinkedPlans row={row}/><h3>断货修正与到货预测</h3><dl>{[['原始 / 修正近期日销',`${n(demand?.rawDaily,2)} / ${n(demand?.adjustedDaily,2)} 件`],['有效采样 / 有货 / 见零库存',`${demand?.qualifiedDays||0} / ${demand?.inStockDays||0} / ${demand?.zeroDays||0} 天`],['目标期内已排期',`${n(row.datedInbound)} 件`],['逾期待核对',`${n(row.overdue)} 件（已抵扣）`],['预计到货日结余',`${n(row.leadBalance,1)} 件`],['到货前累计缺口',`${n(row.beforeLeadGap)} 件`],['首次预计缺口日',row.quantity===null?'待核实':row.firstShortage||'目标期内未预测到缺口']].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>{(row.beforeLeadGap??0)>0&&<p className="form-error">预计到货前有缺口，请核对在途日期、加急或跨集群调拨。</p>}<h3>库存与到货时间线</h3><p className="muted-text">建议量已抵扣所有未忽略的余量。时间线只在已知到货日的日末计入到货，负数表示累计缺口。</p><div className="projection-table table-scroll"><table><thead><tr><th className="num">日期</th><th className="num">计划到货</th><th className="num">到货前结余</th><th className="num">日末结余</th></tr></thead><tbody>{(row.timeline||[]).filter((t)=>t.day===0||t.incoming>0||t.day===row.rule.lead||t.day===row.rule.target||t.date===row.firstShortage).map((t)=><tr key={t.date}><td className="num">{t.date}{t.day===row.rule.lead?' · 常规到货日':''}</td><td className="num">{n(t.incoming)}</td><td className="num">{n(t.beforeArrival,2)}</td><td className={'num '+(t.balance<0?'orange-text':'')}>{n(t.balance,2)}</td></tr>)}</tbody></table></div><h3>每日库存观测</h3><p className="muted-text">展示完整历史日期的最低观测库存；缺失日期不补零。当天观测在次日纳入，连续全天有货无法仅凭采样保证。</p><div className="snapshot-strip">{(row.history||[]).map((s)=><span key={s.date} title={`${s.observation.samples} 次采样 · ${s.observation.first} 至 ${s.observation.last}`} className={s.observation.min===0?'zero':''}>{s.date.slice(5)}<b>{n(s.observation.min)}</b></span>)}{!row.history?.length&&<p className="muted-text">{row.scope==='store'?'整店模式不合并各集群的最低采样库存，请切回分集群查看历史观测。':'尚无历史快照。从成功同步库存开始积累，保留最近 120 天。'}</p>}</div><div className="modal-actions"><LiquidButton className="button primary" disabled={row.stop?.stopped||!row.hasStock||row.cluster==='未映射集群'} onClick={onArrange}>{row.scope==='store'?'按集群安排补货':'安排补货'}</LiquidButton></div></div>;
}
