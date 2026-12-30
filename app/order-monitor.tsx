'use client';
import {tableValue} from './table-value';
import {TableSkeleton} from './table-skeleton';
import type {ScopeMatch} from '../lib/inventory-types';
import {IssueFold} from "./issue-fold";
import {useEffect,useEffectEvent,useMemo,useRef,useState} from 'react';
import {ChevronDown,FileSpreadsheet,RefreshCw,TriangleAlert} from 'lucide-react';
import {bills,defaultPolicy,money,billingDays,type Bill,type Statement} from '../lib/order-finance';
import {loadStatements,type Shop,type Result} from '../lib/finance-client';
import {FilterDate} from './filter-date';
import {FilterSelect} from './filter-select';
import {SyncButton} from './sync-button';
import {SkuCategoryFilter,useSkuCategories} from './sku-category-context';
import {ReasonBreakdown} from './reason-breakdown';
import {billReasons,productOffers} from '../lib/reason-summary';

const ago=(n:number)=>new Date(Date.now()+10800000-n*86400000).toISOString().slice(0,10);
const empty:Result={reports:[],warnings:[],failed:0,at:0};
const pref='kroom:finance-multiple';
const byExpense=(g:Bill)=>[...g.fees].sort(([a,x],[b,y])=>Number(g.spikes.has(b))-Number(g.spikes.has(a))||y-x);
const modes=['全部记录','仅看警报','净额为负','费用偏高','待核实'];
type Sheet={shop:string;file:string;statement:Statement};
export function OrderMonitor({stores,matches}:{matches?:ScopeMatch;stores:Shop[]}){
  const enabled=stores.filter(s=>s.enabled);
  const [shop,pick]=useState(''),[from,setFrom]=useState(()=>ago(7)),[to,setTo]=useState(()=>ago(1));
  const [source,setSource]=useState('api'),[unit,setUnit]=useState('RUB'),[sheet,setSheet]=useState<Sheet>();
  const [loading,setLoading]=useState(false),[progress,setProgress]=useState(0),[error,setError]=useState('');
  const [state,setState]=useState({scope:'',result:empty});
  const [query,setQuery]=useState(''),[mode,setMode]=useState(0),[page,setPage]=useState(0);
  const [multiple,setMultiple]=useState(()=>{
    try{const n=Number(localStorage.getItem(pref));if([1.5,2,3,5].includes(n))return n;}catch{}
    return defaultPolicy.multiple;
  });
  const [category,setCategory]=useState('');
  const [byFee,setByFee]=useState(false),[reason,setReason]=useState('');
  const [request,setRequest]=useState({scope:'',revision:0});
  const file=useRef<HTMLInputElement>(null),started=useRef('');
  const api=source==='api';
  const selected=shop||enabled[0]?.id||'';
  const shops=enabled.filter(s=>s.id===selected||selected==='*');
  const identity=JSON.stringify(shops.map(s=>[s.id,s.client_id]));
  const scope=JSON.stringify([identity,from,to]);
  const ready=state.scope===scope;
  const result=ready?state.result:empty;
  const imported=sheet?.shop===identity?sheet:undefined;
  const categories=useSkuCategories();
  function reset(){setMode(0);setPage(0);setQuery('');setCategory('');setReason('');setError('');}
  // A new array with the same shop IDs must not abort an in-flight request.
  const readShops=useEffectEvent(()=>shops);
  useEffect(()=>{
    const shops=readShops();
    if(!api||!shops.length)return;
    const manual=request.scope===scope&&request.revision>0;
    if(!manual&&started.current)return;
    const controller=new AbortController();
    const run=async()=>{
      try{
        billingDays(from,to);
        if(to>ago(0))throw new Error('结束日期不能晚于今天');
        started.current=scope;
        setProgress(0);setLoading(true);setError('');
        const data=await loadStatements(shops,from,to,manual,controller.signal,
          (n,total)=>{if(!controller.signal.aborted)setProgress(n/total);});
        if(controller.signal.aborted)return;
        setState(old=>{
          if(data.failed&&old.scope===scope&&old.result.reports.length===shops.length)
            return {scope,result:{...old.result,warnings:['读取未完成，保留上次完整结果',...data.warnings.map(w=>w.replace('（该店未计入）',''))]}};
          return {scope,result:data};
        });
        setPage(0);
      }catch(e){if(!controller.signal.aborted)setError((e as Error).message);}
      finally{if(!controller.signal.aborted)setLoading(false);}
    };
    const timer=setTimeout(run,100);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[api,scope,from,to,request]);
  async function upload(f:File){
    if(shops.length!==1)return;
    setLoading(true);setError('');
    try{
      const {readFinanceFile}=await import('../lib/finance-import');
      const entries=await readFinanceFile(f,unit);
      setSheet({shop:identity,file:f.name,statement:{storeId:shops[0].id,store:shops[0].name,entries}});
      reset();
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  const billsInRange=useMemo(()=>bills(api?result.reports:imported?[imported.statement]:[],{...defaultPolicy,multiple}),
    [api,result,imported,multiple]);
  const all=useMemo(()=>matches?billsInRange.filter(matches):billsInRange,[billsInRange,matches]);
  const offerFor=useMemo(()=>productOffers(stores,categories.data?.products??[],all),[stores,categories.data,all]);
  const warnings=all.filter(g=>g.reasons.length);
  const filtered=useMemo(()=>all.filter(g=>{
    const search=query.trim().toLowerCase();
    return categories.matches(category,g.storeId,'',[...g.skus])&&
      [true,g.reasons.length>0,g.net<0&&!!g.id,g.spikes.size>0,!g.id||g.unresolved][mode]&&
      (!search||[g.id,g.store,...g.skus,...Array.from(g.skus,sku=>offerFor(g.storeId,sku)),...g.fees.keys(),...g.entries.map(e=>e.serial)].some(s=>s.toLowerCase().includes(search)));
  }),[all,mode,query,category,categories,offerFor]);
  const alerts=useMemo(()=>filtered.filter(g=>g.reasons.length),[filtered]);
  const labels=useMemo(()=>alerts.flatMap(g=>billReasons(g,byFee)),[alerts,byFee]);
  const rows=reason?alerts.filter(g=>billReasons(g,byFee).includes(reason)):filtered;
  function drill(value:string){setReason(value);setPage(0);}
  const last=Math.max(0,Math.ceil(rows.length/25)-1),index=Math.min(last,page);
  const loaded=api?!!result.reports.length:!!imported;
  const review=all.filter(g=>!g.id||g.unresolved).length;
  function show(n:number){setMode(n);drill('');}
  if(!enabled.length)return <div className="notice neutral">请先启用一家店铺。</div>;
  return <div className="finance">
    <div className="filterbar work-filter-surface">
      <label>数据来源<FilterSelect aria-label="数据来源" value={source} disabled={loading} onValueChange={s=>{
        setSource(s);if(s==='file'&&selected==='*')pick('');setRequest({scope:'',revision:0});reset();
      }}><option value="api">Ozon 经济报表</option><option value="file">导入报表</option></FilterSelect></label>
      <label>店铺<FilterSelect aria-label="计费店铺" disabled={loading} value={selected} onValueChange={s=>{pick(s);reset();setRequest({scope:'',revision:0});}}>
        {api&&<option value="*">全部店铺</option>}{enabled.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </FilterSelect></label>
      {api?<><label>从<FilterDate label="计费开始日" value={from} disabled={loading} onValueChange={s=>{setFrom(s);reset();setRequest({scope:'',revision:0});}} max={ago(0)}/></label>
        <label>至<FilterDate label="计费结束日" value={to} disabled={loading} onValueChange={s=>{setTo(s);reset();setRequest({scope:'',revision:0});}} max={ago(0)}/></label>
        <SyncButton className="button primary" running={loading} success={loaded&&!result.warnings.length&&!error} progress={progress}
          busyLabel="读取中" onClick={()=>setRequest(r=>({scope,revision:r.revision+1}))}><RefreshCw size={16}/>同步账单</SyncButton></>:
        <><label>缺省币种<FilterSelect aria-label="缺省币种" value={unit} disabled={loading} onValueChange={s=>{setUnit(s);setSheet(undefined);}}>
          {['RUB','CNY','USD'].map(s=><option key={s} value={s}>{s}</option>)}</FilterSelect></label>
          <input type="file" hidden ref={file} accept=".xlsx,.csv" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void upload(f);}}/>
          <button className="button primary" disabled={loading} onClick={()=>file.current?.click()}><FileSpreadsheet size={17}/>{loading?'读取中':'选择报表'}</button></>}
    </div>
    <div className="finance-context">
      <span>{api?'莫斯科时间 · 单次最多 31 天'+(result.at?' · 最近读取 '+new Date(result.at).toLocaleString('zh-CN',{timeZone:'Europe/Moscow',hour12:false}):''):
        (imported?imported.file+' · '+imported.statement.entries.length+' 行 · ':'')+'XLSX / CSV · 仅在本页分析，不与接口合并'}</span>
      <details className="operation-details"><summary>预警规则</summary>
        <p>按店铺、计费 ID 和币种汇总所选期内全部正负金额。净额为负时列出主要扣项，跨期退款或延迟入账也可能触发，净额不等于利润。</p>
        <p>单一 SKU 的同类费用按计费 ID 累加支出，与同店、同币种、同 SKU 的其他至少 5 个计费 ID 比较。超过中位数的 {multiple} 倍才提示。未按件数折算，请核对多件订单。</p>
        <p>缺少计费 ID 的流水单列待核实，不合并或报警。未拆分流水按原净额纳入，暂不比较费用。导入时使用首个包含计费 ID、计费类型、总金额的工作表，按整表分析。</p>
      </details>
    </div>
    {error&&<IssueFold dataIssue label="异常"><div role="alert" className="notice error">{error}</div></IssueFold>}
    {api&&result.warnings.length>0&&<IssueFold dataIssue label="流水提示"><div className="notice amber-notice" role="alert"><div>{result.warnings.map(w=><div key={w}>{w}</div>)}</div></div></IssueFold>}
    {loaded&&<>
      <section className="finance-kpis" aria-label="计费汇总">
        {['计费 ID','净额为负','费用偏高','待核实'].map((label,i)=><button key={label} onClick={()=>{show([0,2,3,4][i]);setQuery('');setCategory('');}} aria-pressed={mode===[0,2,3,4][i]}>
          <span>{label}</span><strong>{[all.filter(g=>g.id).length,warnings.filter(g=>g.net<0).length,warnings.filter(g=>g.spikes.size).length,review][i]}</strong>
        </button>)}
      </section>
      {warnings.length>0&&<div role="alert" className="finance-alert"><TriangleAlert size={20}/><div><b>{warnings.length} 个计费 ID 需核对</b>
        <span>{warnings[0].store} · {warnings[0].id} · {warnings[0].reasons.join('、')} · {byExpense(warnings[0]).slice(0,2).map(([k,v])=>k+' −'+money(v)).join('、')} {warnings[0].currency}</span>
        {!!warnings[0].skus.size&&<span>{Array.from(warnings[0].skus,sku=>(offerFor(warnings[0].storeId,sku)||'货号未匹配')+' · SKU '+sku).join('，')}</span>}
        </div><button onClick={()=>{show(1);setQuery('');setCategory('');}}>查看警报</button></div>}
      <ReasonBreakdown title="异常原因占比" labels={labels} unit={byFee?'单':'次'}
        selection={reason} onSelect={drill}
        caption={byFee?'每个异常计费 ID 按累计支出最大的扣项计一次，金额相同归为并列':
          alerts.length+' 个异常计费 ID · 每种触发原因各计一次'}
        tools={<div className="breakdown-switch">{['触发原因','主要扣项'].map((s,i)=>
          <button key={s} aria-pressed={byFee===!!i} onClick={()=>{setByFee(!!i);drill('');}}>{s}</button>)}</div>}/>
    </>}
    <section className="panel">
      <div className="panel-head"><h2>计费明细</h2><div className="finance-controls">
        <input aria-label="搜索计费明细" placeholder="货号、SKU、单号或费用" value={query} onChange={e=>{setQuery(e.target.value);drill('');}}/>
        <SkuCategoryFilter value={category} onChange={s=>{setCategory(s);drill('');}}/>
        <FilterSelect aria-label="警报筛选" value={mode} onValueChange={s=>show(+s)}>{modes.map((s,i)=><option key={s} value={i}>{s}</option>)}</FilterSelect>
        <FilterSelect aria-label="费用偏高阈值" value={multiple} onValueChange={s=>{setMultiple(+s);drill('');try{localStorage.setItem(pref,s);}catch{}}}>
          {[1.5,2,3,5].map(n=><option value={n} key={n}>中位数 × {n}</option>)}</FilterSelect>
      </div></div>
      {rows.length>0?<div className="table-scroll wb-table-scroll"><table className="wb-table wb-freeze-1"><thead><tr>
        <th>店铺 / 计费 ID</th><th>货号 / SKU / 分类</th><th className="num">收入</th><th className="num">支出</th><th className="num">净额</th><th>警报 / 主要扣项</th><th>流水</th>
      </tr></thead><tbody>{rows.slice(index*25,index*25+25).map(g=><BillRow key={JSON.stringify([g.storeId,g.id,g.currency,g.serial])} bill={g} offerFor={offerFor}/>)}</tbody></table></div>:
        loading?<TableSkeleton columns={7} rows={8} label="正在读取账单"/>:
        <p className="ads-empty">{!loaded?api?'点击「同步账单」读取所选店铺和日期。':'选择店铺并导入含计费 ID、计费类型、总金额的报表。':all.length?'没有符合条件的记录':'报表期内没有计费记录'}</p>}
      {loaded&&<div className="table-foot"><span>共 {rows.length} 条</span><div><button disabled={!index} onClick={()=>setPage(index-1)}>上一页</button><span>{index+1} / {last+1}</span><button disabled={index>=last} onClick={()=>setPage(index+1)}>下一页</button></div></div>}
    </section>
  </div>;
}

function BillRow({bill:g,offerFor}:{bill:Bill;offerFor:ReturnType<typeof productOffers>}){
  const [open,setOpen]=useState(false);
  const categories=useSkuCategories();
  function product(sku:string,withCategory=false){
    const offer=offerFor(g.storeId,sku);
    return <span className="product-pair" key={sku}><strong title={offer}>{offer||(categories.loading?'正在匹配货号…':'货号未匹配')}</strong>
      <span>{sku}{withCategory?' · '+categories.label(g.storeId,'',sku):''}</span></span>;
  }
  const fees=byExpense(g);
  return <><tr>
    <td><b>{g.id||'缺少计费 ID'}</b><small>{g.store} · {g.currency}</small></td>
    <td>{g.skus.size?Array.from(g.skus,sku=>product(sku,true)):tableValue(null)}</td>
    <td className="num">{money(g.income)}</td><td className="num">{money(g.expense)}</td>
    <td className={'num '+(g.net<0?'finance-loss':'')}><b>{money(g.net)}</b></td>
    <td>{g.reasons.length>0&&<b className="finance-loss">{g.reasons.join('、')}</b>}
      {(!g.id||g.unresolved)&&<b>{g.reasons.length?' · ':''}待核实</b>}
      {!g.reasons.length&&g.id&&!g.unresolved&&<span>未触发</span>}
      {fees.slice(0,2).map(([k,v])=><small key={k}>{k} −{money(v)}</small>)}</td>
    <td><button className="fee-offer" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'收起':'明细'} ({g.entries.length}) <ChevronDown size={15}/></button></td>
  </tr>{open&&<tr><td colSpan={7}><div className="finance-lines">
    <b>{g.id||'独立流水'} · {g.currency} · 收入 {money(g.income)} − 支出 {money(g.expense)} = {money(g.net)}</b>
    {g.net<0&&g.id&&<p>期内支出超过收入 {money(-g.net)}，请核对退款、跨期入账和以下扣费。</p>}
    {[...g.spikes].map(([k,base])=><p key={k} className="finance-loss">{k} · 合计支出 {money(g.fees.get(k)!)}，同类中位数 {money(base)}，为其 {(g.fees.get(k)!/base).toFixed(2)} 倍</p>)}
    <div><b>计费日期</b><b>流水号 / 表格行</b><b>货号 / SKU</b><b>费用项目</b><b>金额</b></div>
    {g.entries.map(e=>(e.charges.length?e.charges:[{name:'零金额流水',amount:0,sku:''}]).map((c,i)=>
      <div key={e.serial+'-'+i}><span>{e.day||'—'}</span><span>{e.serial}</span><span>{c.sku?product(c.sku):e.relatedSkus?.length?e.relatedSkus.map(sku=>product(sku)):'—'}</span>
        <span className={g.spikes.has(c.name)&&c.amount<0?'finance-loss':''}>{c.name}{g.spikes.has(c.name)&&c.amount<0?' · 偏高':''}</span>
        <b className={c.amount<0?'finance-loss':''}>{money(c.amount)}</b></div>))}
  </div></td></tr>}</>;
}
