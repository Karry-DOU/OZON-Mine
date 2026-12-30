'use client';
import {wasCancelled} from './request-control';
import type {DashboardData,InventoryRow} from '../lib/inventory-types';
import {FilterSelect} from './filter-select';
import {FilterDate} from './filter-date';
import {SkuCategoryFilter, useSkuCategories} from './sku-category-context';
import {LiquidButton} from './liquid-controls';
import {clusterLabel} from '../lib/cluster-label';
import {useState,useRef,useEffect} from 'react';
import {RecordConfidence} from './record-confidence';
import {canOrder,type StopPolicy} from '../lib/operations';
import {addInboundMatrix} from '../lib/inbound-matrix';
import {moscowDay,shiftDay,pending} from '../lib/replenishment';
import {addOrderMatrices} from '../lib/order-matrix';
import {workbook,addSheet,downloadBook,readImport} from '../lib/workbook';

type ImportPreview={checksum:string;ready:number;errors:number;duplicates:number;results:({line:number;state:string;message:string}&Partial<ReturnType<typeof import('../lib/operations').normalizeImport>>)[]};
type Product=Pick<InventoryRow,'storeId'|'store'|'offer'>&{clusters:Set<string>;stock:number|null;policy?:StopPolicy};
async function post<T=ImportPreview>(path:string,body:unknown){const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await r.json() as T&{error?:string};if(!r.ok)throw new Error(data.error||'保存失败');return data;}
function Dialog({title,onClose,children}:{title:string;onClose:()=>void;children:React.ReactNode}){return <div className="modal-backdrop"><section className="modal ops-modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-head"><h2>{title}</h2><button aria-label="关闭操作窗口" onClick={onClose}>×</button></div>{children}</section></div>;}

export function OrderSheet({rows,onClose}:{rows:InventoryRow[];onClose:()=>void}){
  const categories=useSkuCategories();
  const verification=useRef<AbortController|null>(null);
  useEffect(()=>()=>verification.current?.abort(),[]);
  const [lines,setLines]=useState(()=>rows.filter(canOrder).map(r=>({...r,orderQuantity:r.quantity??0,reason:''})));
  const [expandedId,setExpandedId]=useState<string|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false);
  async function save(){setBusy(true);setError('');try{
    if(!lines.length||lines.some(r=>!Number.isInteger(r.orderQuantity)||r.orderQuantity<1||r.orderQuantity>1000000))throw new Error('每行补货量须为 1–1000000 的整数');
    if(lines.some(r=>r.orderQuantity!==r.quantity&&!r.reason.trim()))throw new Error('修改建议量后，请填写调整原因');
    // Fetch current eligibility immediately before export; never export stopped or stale rows silently.
    verification.current?.abort();
    const ctrl=new AbortController();verification.current=ctrl;
    const res=await fetch('/api/dashboard',{signal:ctrl.signal});if(!res.ok)throw new Error('无法核实最新库存，请稍后重试');const fresh=await res.json() as DashboardData;ctrl.signal.throwIfAborted();
    for(const line of lines){
      const minimum=fresh.rows?.find((row)=>row.id===line.id)?.minimum;
      if(line.scope!=='store'&&minimum&&line.orderQuantity<minimum)throw new Error(line.offer+' · '+line.cluster+' 至少送货 '+minimum+' 件');
    }
    if(lines.some(r=>![...(fresh.rows||[]),...(fresh.aggregatedRows||[])].some((n)=>n.id===r.id&&canOrder(n)&&n.quantity===r.quantity)))throw new Error('库存建议或停售状态已变化，请关闭后重新选择并生成');
    const book=await workbook(),stamp=new Date().toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
    addOrderMatrices(book,lines);
    addSheet(book,'补货明细',['统计口径','店铺','店铺ID','集群','货号','商品名称','分类','建议数量','确认补货量','参考到货日','可信度','调整原因','生成时间（北京）'],lines.map(r=>[r.scope==='store'?'不分集群':'分集群',r.store,r.storeId,r.scope==='store'?'全部集群（待分配）':clusterLabel(r.cluster),r.offer,r.name,categories.label(r.storeId,r.offer,r.sku),r.quantity,r.orderQuantity,shiftDay(moscowDay(),r.rule.lead),r.demand?.confidence==='medium'?'中等':'低',r.reason,stamp]));
    addSheet(book,'使用说明',['项目','说明'],[['用途','采购与发货核对；未向 Ozon 下单，也未登记在途。'],['到货日期','参考到货日按模型周期计算，发货时请核实。'],['导入在途','确认发货后，在补货计划下载在途模板并填写实际批次、数量和预计到货日。'],['数量来源','按表内统计口径预测；整店汇总使用默认规则，发货前须分配实际集群并核对当地库存。低可信度数据需要人工复核。']]);
    ctrl.signal.throwIfAborted();await downloadBook(book,'Ozon-补货单-'+moscowDay());setDone(true);
  }catch(cause){if(wasCancelled(cause))return;const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}finally{setBusy(false);}}
  return <Dialog title="生成补货单" onClose={()=>{if(!busy)onClose();}}><p>共 {lines.length} 条，确认补货 <b>{lines.reduce((n,r)=>n+(Number(r.orderQuantity)||0),0).toLocaleString()} 件</b>。按所选统计口径保留明细，导出后不会自动登记在途。{lines[0]?.scope==='store'&&'整店补货量尚未分配集群，发货前请切回分集群核对。'}</p><div className="ops-table table-scroll"><table><thead><tr><th>货号 / 店铺</th><th>分类</th><th>集群</th><th className="num">建议</th><th className="num">确认补货量</th><th>调整原因</th><th/></tr></thead><tbody>{lines.map((r,i)=><tr key={r.id}><td><b>{r.offer}</b><small>{r.store}</small><button type="button" className="text-button" aria-expanded={expandedId===r.id} aria-label={'查看 '+r.store+' '+r.offer+' '+clusterLabel(r.cluster)+' 的建议依据'} onClick={()=>setExpandedId(expandedId===r.id?null:r.id)}>{expandedId===r.id?'收起详情':'查看详情'}</button>{expandedId===r.id&&<RecordConfidence demand={r.demand}/>}</td><td>{categories.label(r.storeId,r.offer,r.sku)}</td><td>{clusterLabel(r.cluster)}</td><td className="num">{r.quantity}</td><td className="num"><input aria-label={'确认补货量 '+r.offer+' '+clusterLabel(r.cluster)} type="number" min="1" max="1000000" value={r.orderQuantity} onChange={e=>{setDone(false);setLines(lines.map((x,j)=>j===i?{...x,orderQuantity:Number(e.target.value)}:x));}}/></td><td><input aria-label={'调整原因 '+r.offer+' '+clusterLabel(r.cluster)} maxLength={300} placeholder="改量后必填" value={r.reason} onChange={e=>setLines(lines.map((x,j)=>j===i?{...x,reason:e.target.value}:x))}/></td><td><button className="text-button" onClick={()=>setLines(lines.filter((_,j)=>j!==i))}>移除</button></td></tr>)}</tbody></table></div>{error&&<p className="form-error" role="alert">{error}</p>}{done&&<p className="notice neutral" role="status">补货单已开始下载。</p>}<div className="modal-actions"><LiquidButton className="button" disabled={busy} onClick={onClose}>关闭</LiquidButton><LiquidButton className="button primary" disabled={busy||!lines.length} onClick={save}>{busy?'生成中…':'下载 Excel 补货单'}</LiquidButton></div></Dialog>;
}

export function BulkImport({data,onRefresh,onClose}:{data:DashboardData|null;onRefresh:()=>Promise<void>;onClose:()=>void}){
  const categories=useSkuCategories();
  const [cells,setCells]=useState<unknown[][]>([]),[preview,setPreview]=useState<ImportPreview|null>(null),[fileName,setFileName]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState('');
  const stores=(data?.stores||[]).filter((s)=>s.enabled);
  const [storeId,setStoreId]=useState(''),[eta,setEta]=useState(''),[status,setStatus]=useState('已安排'),[file,setFile]=useState<File>();
  const store=stores.find((s)=>s.id===storeId)||stores[0];
  function invalidate(){setPreview(null);setCells([]);setError('');setDone('');}
  async function template(){if(!store)return;setBusy(true);setError('');try{const book=await workbook();
    addInboundMatrix(book,stores.filter((s)=>s.name===store.name).length>1?store.id:store.name);
    addSheet(book,'货号集群映射',['店铺ID','店铺','货号','集群','补货状态','分类'],(data?.rows||[]).filter((r)=>r.storeId===store.id&&r.hasStock&&!r.unmapped&&r.cluster!=='未映射集群').map((r)=>[r.storeId,r.store,r.offer,clusterLabel(r.cluster),r.stop?.stopped?'已停售':'正常',categories.label(r.storeId,r.offer,r.sku)]));
    addSheet(book,'填写说明',['字段','填写方式'],[['货号','以文本填写。每行一个货号，各集群列填写实际发货件数。可在合计前插入行。'],['数量与合计','自动汇总；未分配的集群留空或填 0。可按映射表替换或添加集群列。'],['送仓编号','在底部按集群填写文本编号，作为该列的发货批次。'],['预计到货日和状态','在网页选择，应用于本次矩阵的全部明细。不同到货日或状态请分开导入。'],['导入限制','每次最多 200 条非零分配、2 MB。相同批次与货号、集群重导会跳过；内容变化须在原计划中修改。']]);
    await downloadBook(book,'Ozon-补货计划导入模板-'+store.name);}catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}finally{setBusy(false);}}
  async function choose(file?:File){if(!file)return;setFile(file);setBusy(true);invalidate();setFileName(file.name);try{const rows=await readImport(file,{store,eta,status});setCells(rows);setPreview(await post('plans/import',{mode:'preview',rows}));}catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}finally{setBusy(false);}}
  async function commit(){setBusy(true);setError('');try{const result=await post('plans/import',{mode:'commit',rows:cells,checksum:preview!.checksum});setPreview(null);setCells([]);setDone(`已导入 ${result.ready} 条，跳过 ${result.duplicates} 条重复记录。`);await onRefresh();}catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);try{setPreview(await post('plans/import',{mode:'preview',rows:cells}));}catch(previewError){
      setPreview(null);setError(e.message+'；重新预览失败：'+(previewError instanceof Error?previewError.message:'请重新选择文件'));
    }}finally{setBusy(false);}}
  return <Dialog title="批量导入在途" onClose={()=>{if(!busy)onClose();}}><p>填写各集群件数与送仓编号，选到货日后上传。</p><div className="form-grid"><label>模板店铺<select disabled={busy} value={store?.id||''} onChange={e=>{setStoreId(e.target.value);invalidate();}}>{stores.map((s)=><option key={s.id} value={s.id}>{s.name} · {s.id}</option>)}</select></label><label>预计到货日（莫斯科日期）<FilterDate label="预计到货日" disabled={busy} value={eta} onValueChange={nextValue=>{setEta(nextValue);invalidate();}}/></label><label>本批状态<select disabled={busy} value={status} onChange={e=>{setStatus(e.target.value);invalidate();}}><option>已安排</option><option>运输中</option></select></label></div><div className="ops-toolbar"><LiquidButton className="button" disabled={busy||!store} onClick={template}>下载 Excel 模板及映射表</LiquidButton><label className="button file-button">选择 XLSX / CSV<input type="file" accept=".xlsx,.csv" disabled={busy} onChange={e=>{void choose(e.target.files?.[0]);e.target.value='';}}/></label>{file&&!preview&&<LiquidButton className="button" disabled={busy} onClick={()=>choose(file)}>重新预览</LiquidButton>}</div><p className="muted-text">{busy?'处理中…':fileName||'支持 .xlsx 或 UTF-8 CSV，每次最多 200 行、2 MB。'} 同一批货请勿同时手工登记和批量导入。</p>{preview&&<><div className="ops-summary"><span>可导入 <b>{preview.ready}</b></span><span>重复跳过 <b>{preview.duplicates}</b></span><span>错误 <b>{preview.errors}</b></span></div><div className="ops-table table-scroll"><table><thead><tr><th className="num">明细序号</th><th>批次 / 货号</th><th>分类</th><th>店铺ID / 集群</th><th className="num">数量 / 到货日</th><th>校验结果</th></tr></thead><tbody>{preview.results.map((r)=><tr key={r.line}><td className="num">{r.line}</td><td>{r.batch||'—'}<small>{r.offer}</small></td><td>{r.storeId&&r.offer?categories.label(r.storeId,r.offer):'—'}</td><td>{r.storeId}<small>{clusterLabel(r.cluster??"")}</small></td><td className="num">{r.quantity}<small>{r.eta}</small></td><td className={r.state==='error'?'orange-text':''}>{r.message}</td></tr>)}</tbody></table></div></>}{error&&<p className="form-error" role="alert">{error}</p>}{done&&<p className="notice neutral" role="status">{done}</p>}<div className="modal-actions"><LiquidButton className="button" disabled={busy} onClick={onClose}>关闭</LiquidButton><LiquidButton className="button primary" disabled={busy||!preview||preview.errors>0||!preview.ready} onClick={commit}>确认导入 {preview?.ready||0} 条</LiquidButton></div></Dialog>;
}

export function StopForm({product,policy,onRefresh,onClose}:{product:Pick<Product,'offer'|'store'|'storeId'>;policy?:StopPolicy;onRefresh:()=>Promise<void>;onClose:()=>void}){
  const [reason,setReason]=useState(policy?.reason||''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function save(){setBusy(true);setError('');try{await post<unknown>('stopped',{storeId:product.storeId,offer:product.offer,stopped:!policy?.stopped,reason,version:policy?.version||0});await onRefresh();onClose();}catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}finally{setBusy(false);}}
  return <Dialog title={policy?.stopped?'恢复货号补货':'设置停售货号'} onClose={()=>{if(!busy)onClose();}}><p><b>{product.offer}</b> · {product.store||product.storeId}</p><p>{policy?.stopped?'恢复后，将根据最新库存与销量重新生成各集群的补货建议。':'停售将应用于该店铺的所有集群，停止补货提醒、补货单选择和新增在途。库存与已有计划继续保留。此操作不会在 Ozon 下架商品。'}</p><label className="ops-field">停售原因<input maxLength={300} placeholder="例如：产品停产、季节结束、清仓不再补货" value={reason} onChange={e=>setReason(e.target.value)}/></label>{error&&<p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><LiquidButton className="button" disabled={busy} onClick={onClose}>取消</LiquidButton><LiquidButton className="button primary" disabled={busy||!policy?.stopped&&!reason.trim()} onClick={save}>{busy?'保存中…':policy?.stopped?'恢复补货':'确认停售'}</LiquidButton></div></Dialog>;
}

export function StoppedPanel({data,onRefresh}:{data:DashboardData|null;onRefresh:()=>Promise<void>}){
  const [query,setQuery]=useState(''),[filter,setFilter]=useState('stopped'),[edit,setEdit]=useState<Product|null>(null);
  const categories=useSkuCategories();
  const [category,setCategory]=useState('');
  const products=new Map<string,Product>();
  for(const r of data?.rows||[]){const k=JSON.stringify([r.storeId,r.offer]);const p=products.get(k)||{...r,clusters:new Set<string>(),stock:0};p.clusters.add(r.cluster);p.stock=p.stock===null||r.available===null?null:p.stock+r.available;products.set(k,p);}
  for(const p of data?.stopped||[]){const k=JSON.stringify([p.storeId,p.offer]);if(!products.has(k))products.set(k,{storeId:p.storeId,store:data?.stores.find((s)=>s.id===p.storeId)?.name||p.storeId,offer:p.offer,clusters:new Set<string>(),stock:null});}
  const rows=[...products.values()].map(p=>({...p,policy:data?.stopped.find((s:StopPolicy)=>s.storeId===p.storeId&&s.offer===p.offer)})).filter(p=>(filter==='all'||(filter==='stopped'?p.policy?.stopped:!p.policy?.stopped))&&categories.matches(category,p.storeId,p.offer)&&[p.offer,p.store].some(x=>String(x).toLowerCase().includes(query.toLowerCase())));
  return <><section className="panel"><div className="panel-head"><div><h2>停售货号管理</h2></div><span className="count">{(data?.stopped||[]).filter((p:StopPolicy)=>p.stopped).length} 个已停售</span></div><div className="table-controls work-filter-surface"><SkuCategoryFilter value={category} onChange={setCategory}/><input aria-label="搜索停售货号" placeholder="搜索货号或店铺" value={query} onChange={e=>setQuery(e.target.value)}/><FilterSelect aria-label="停售状态筛选" value={filter} onValueChange={nextValue=>setFilter(nextValue)}><option value="stopped">已停售</option><option value="active">正常补货</option><option value="all">全部货号</option></FilterSelect></div><div className="table-scroll"><table><thead><tr><th>货号 / 店铺</th><th>分类</th><th className="num">覆盖集群</th><th className="num">可售库存</th><th className="num">待入库</th><th>状态 / 原因</th><th>操作</th></tr></thead><tbody>{rows.map(p=><tr key={JSON.stringify([p.storeId,p.offer])}><td><b>{p.offer}</b><small>{p.store}</small></td><td>{categories.label(p.storeId,p.offer)}</td><td className="num">{p.clusters.size||'—'}</td><td className="num">{p.stock??'—'}</td><td className="num">{(data?.plans||[]).filter((x)=>x.storeId===p.storeId&&x.offer===p.offer).reduce((n:number,x)=>n+pending(x),0)}</td><td><span className={'badge '+(p.policy?.stopped?'gray':'blue')}>{p.policy?.stopped?'已停售':'正常补货'}</span><small>{p.policy?.stopped?p.policy.reason:'—'}</small></td><td><LiquidButton className="button small" onClick={()=>setEdit(p)}>{p.policy?.stopped?'恢复补货':'设置停售'}</LiquidButton></td></tr>)}</tbody></table></div>{!rows.length&&<div className="empty"><h3>暂无匹配的货号</h3><p>切换“正常补货”或“全部货号”，选择需要停售的货号。</p></div>}</section>{edit&&<StopForm product={edit} policy={edit.policy} onRefresh={onRefresh} onClose={()=>setEdit(null)}/>}</>;
}
