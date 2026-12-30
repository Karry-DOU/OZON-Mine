'use client';
import type {ScopeMatch} from '../lib/inventory-types';
import {IssueFold} from "./issue-fold";
import {AdTiming} from './ad-timing';
import {SyncButton} from './sync-button';
import {FilterSelect} from './filter-select';
import {SkuCategoryFilter, useSkuCategories} from './sku-category-context';
import {everyHalfHour} from './sync-clock';
import {LiquidButton, MetricGlass} from './liquid-controls';
import {useCallback,useEffect,useEffectEvent,useRef,useState} from 'react';
import {adDefaults,addMetrics,ratios,type AdRules} from '../lib/ads-model';
type Ads=Awaited<ReturnType<typeof import('../lib/ads-server').adsData>>&{canSchedule:boolean;scheduleAlerts:string[]};
type Connection=Ads['connections'][number];
type AdView='campaigns'|'products'|'allPromotion';
type AdRow=Ads[AdView][number]&Partial<Ads['products'][number]&Ads['campaigns'][number]&Ads['allPromotion'][number]>;
const fmt=(v:unknown,d=2)=>v==null?'—':Number(v).toLocaleString('zh-CN',{maximumFractionDigits:d});
const pct=(v:unknown)=>v==null?'—':fmt(v)+'%';
const warning=(r:AdRow)=>r.flags.some((f)=>['red','amber'].includes(f.color));
async function api<T=Ads>(body?:unknown,days=14){const res=await fetch('/api/ads'+(body?'':'?days='+days),{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});const data=await res.json() as T&{error?:string};if(!res.ok)throw new Error(data.error||'广告请求失败');return data;}
export function AdvertisingPanel({matches,inventoryVersion,onManage}:{matches?:ScopeMatch;inventoryVersion?:string;onManage:()=>void}){
 const [data,setData]=useState<Ads|null>(null),[days,setDays]=useState(14),[store,setStore]=useState('all'),[view,setView]=useState<AdView>('campaigns'),[query,setQuery]=useState(''),[onlyRisk,setOnlyRisk]=useState(false),[page,setPage]=useState(1);
 const categories=useSkuCategories();
  const [category,setCategory]=useState('');
  const [auto,setAuto]=useState(true);
  const autoScope=useRef('');
  useEffect(()=>{autoScope.current=auto?JSON.stringify([store,days]):''},[store,days,auto]);
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[config,setConfig]=useState<Connection|null>(null),[credentials,setCredentials]=useState({client_id:'',client_secret:''}),[saving,setSaving]=useState(false),[rulesOpen,setRulesOpen]=useState(false),[draft,setDraft]=useState<AdRules>(adDefaults),[detail,setDetail]=useState<AdRow|null>(null);
 const period=useRef(days);useEffect(()=>{period.current=days},[days]);
 const mounted=useRef(true),syncing=useRef(false),generation=useRef(0);
 useEffect(()=>{
   generation.current++;
   mounted.current=true;
   return()=>{mounted.current=false;};
 },[]);
 const reads=useRef(new Map<number,Promise<Ads>>());
 const load=useCallback(async()=>{
  let current=reads.current.get(days);
  if(!current){
   current=api(undefined,days).then(d=>{if(mounted.current&&period.current===days)setData(d);return d;}).finally(()=>reads.current.delete(days));
   reads.current.set(days,current);
  }
  return current;
 },[days]);
 const [previousDays,setPreviousDays]=useState(days);
 if(previousDays!==days){setPreviousDays(days);setData(null)}
 useEffect(()=>{load().catch(e=>setError(e.message));},[load]);
 const syncScheduled=useEffectEvent((id:string)=>sync(false,id,false,true));
 const adStores=JSON.stringify((data?.connections??[]).filter((s)=>s.enabled&&s.configured).map((s)=>s.id));
 useEffect(()=>{
   if(!auto)return;
   const stops=(JSON.parse(adStores) as string[]).map((id,slot)=>store==='all'||id===store?
     everyHalfHour('ads:'+id+':'+days,()=>void syncScheduled(id),undefined,slot):()=>{});
   return ()=>stops.forEach(stop=>stop());
 },[auto,days,store,adStores]);
 const filters=JSON.stringify([days,store,view,query,onlyRisk,category]);
 const [prior,setPrior]=useState({filters,matches});
 if(prior.filters!==filters||prior.matches!==matches){setPrior({filters,matches});setPage(1)}
 useEffect(()=>{if(inventoryVersion&&!syncing.current)load().catch(e=>setError(e.message));},[inventoryVersion,load]);
 const [job,setJob]=useState<{single?:string;shop?:string;part?:number;total?:number;done?:boolean}>({});
 async function sync(force=false,id?:string,retryFailed=false,scheduled=false){
  if(syncing.current)return;syncing.current=true;setBusy(true);setJob({single:id,shop:id});setError('');setMessage('');const g=generation.current;const active=()=>mounted.current&&g===generation.current;
  const shouldContinue=()=>active()&&(force||!!id&&!scheduled||(!document.hidden&&autoScope.current===JSON.stringify([store,days])));
  try{const snapshot=await load();const targets=snapshot.connections.filter((s)=>s.enabled&&s.configured&&(id?s.id===id:store==='all'||s.id===store));if(!targets.length){setError('当前范围尚无广告连接，请先在下方连接 Performance API');return;}
   const failed:string[]=[];let completed=0;
   for(const [index,target] of targets.entries()){if(!shouldContinue())return;
    setJob({single:id,shop:target.id,total:targets.length>1?index/targets.length:undefined});
    try{
    for(let i=0;i<80;i++){
     if(!shouldContinue())return;setProgress(`${target.name} · ${i?'等待归因报表':'获取广告日报'}`);
     const result=await api<Awaited<ReturnType<typeof import('../lib/ads-server').syncAds>>>({action:'sync',id:target.id,days,force:i===0&&force,retryFailed:i===0&&retryFailed,source:scheduled?'poll':'manual',continuation:i>0});
     if(result.total&&result.total>0&&result.completed!=null&&Number.isFinite(result.completed)){
       const part=result.completed/result.total;
       setJob({single:id,shop:target.id,part,total:(index+part)/targets.length});
     }
     if(result.waiting){failed.push(target.name+' · '+(result.rateLimited?'已限流，稍后重试':'稍后重试'));break;}if(result.done){if(result.partial)failed.push(target.name+' · 部分报表待核实');else completed++;break;}if(i===79){failed.push(target.name+' · 报告生成中，可继续同步');break;}
     setProgress(`${target.name} · ${result.stage||'等待报表'}`);await new Promise(resolve=>setTimeout(resolve,Math.max(1000,(result.nextCheckAt??Date.now()+1500)-Date.now())));
    }
   }catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));failed.push(target.name+'：'+e.message);}}
   if(active()){await load();setJob(prev=>({...prev,done:completed===targets.length&&!failed.length}));setMessage(`已同步 ${completed}/${targets.length} 家店铺`);setError(failed.join('；'));}
  }catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));if(active())setError(e.message);}finally{syncing.current=false;if(active()){setBusy(false);setProgress('');}}
 }
 // Background checks only while this page is mounted; server cache limits report generation.
 async function connect(e:React.FormEvent){e.preventDefault();if(!config)return;setSaving(true);setError('');try{await api({action:'connect',id:config.id,...credentials});await load();setConfig(null);setCredentials({client_id:'',client_secret:''});setMessage('广告连接已验证并加密保存，可以同步报表。');}catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}finally{setSaving(false);}}
 async function saveRules(){setSaving(true);setError('');try{await api({action:'rules',rules:draft});await load();setRulesOpen(false);}catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}finally{setSaving(false);}}
 const rows=((data?.[view]||[]) as AdRow[]).filter((r)=>(!matches||matches(r))&&(store==='all'||r.storeId===store)&&(!query||[r.offer,r.title,r.name,r.store].some(v=>String(v||'').toLowerCase().includes(query.toLowerCase())))&&(view!=='products'||categories.matches(category,r.storeId,r.mapped?r.offer:'',r.skus))&&(!onlyRisk||warning(r))).sort((a,b)=>Number(warning(b))-Number(warning(a))||(b.spend||0)-(a.spend||0));
 const total=rows.length?addMetrics(rows):{spend:null,views:null,clicks:null,carts:null,orders:null,revenue:null},ratio=ratios(total);
 const connections=(data?.connections||[]).filter((s)=>s.enabled&&(store==='all'||s.id===store));
 const currentPage=Math.min(page,Math.max(1,Math.ceil(rows.length/20)));
 const trendRows=(data?.trend||[]).filter((r)=>(!matches||matches(r))&&(store==='all'||r.storeId===store)&&r.date>=(data?.window.from??''));
 const dates=Array.from({length:days},(_,i)=>{const d=data?.window.from;return d?new Date(Date.parse(d+'T00:00:00Z')+i*86400000).toISOString().slice(0,10):'';});
 const trend=dates.map(date=>({date,...addMetrics(trendRows.filter((r)=>r.date===date))})),max=Math.max(1,...trend.map(r=>r.spend||0));
 function exportCsv(){if(!data)return;const safe=(v:unknown)=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"';const columns=['报表口径','店铺','货号或活动',...(view==='products'?['分类']:[]),'付费类型','开始日期','结束日期','花费RUB','曝光','点击','加购量','加购率%','归因订单','归因销售额RUB','CTR%','CPC','CVR%','CPA','ROAS','ACOS%','数据状态','评估'];
  const content=[columns,...rows.map(r=>[view==='campaigns'?'活动日报':view==='products'?'货号专用报表':'全商品CPO专用报表',r.store,r.offer||r.title,...(view==='products'?[categories.label(r.storeId,r.mapped?r.offer:'',r.skus)]:[]),r.payment,data.window.from,data.window.to,r.spend,r.views,r.clicks,r.carts,r.cartRate,r.attribution===false?null:r.orders,r.attribution===false?null:r.revenue,r.ctr,r.cpc,r.attribution===false?null:r.cvr,r.attribution===false?null:r.cpa,r.attribution===false?null:r.roas,r.attribution===false?null:r.acos,r.stale?'待更新':r.attribution===false?'归因待核对':'平台归因口径',r.flags.map((f)=>f.label).join('；')])].map(row=>row.map(safe).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\ufeff'+content],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=`Ozon-广告-${view}-${data.window.to}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
 }
 return <div className="ads-page">
  <section className="filterbar work-filter-surface"><label><span>店铺</span><FilterSelect aria-label="广告店铺筛选" disabled={busy} value={store} onValueChange={nextValue=>setStore(nextValue)}><option value="all">全部店铺</option>{data?.connections.filter((s)=>s.enabled).map((s)=><option value={s.id} key={s.id}>{s.name}</option>)}</FilterSelect></label><label><span>周期</span><FilterSelect aria-label="广告统计周期" disabled={busy} value={days} onValueChange={nextValue=>setDays(Number(nextValue))}>{[7,14,28].map(n=><option value={n} key={n}>近 {n} 个完整自然日</option>)}</FilterSelect></label><LiquidButton className="button" onClick={()=>{setDraft({...data?.rules||adDefaults});setRulesOpen(true);}}>评估阈值</LiquidButton><SyncButton className="button primary" running={busy&&!job.single} progress={job.total} success={!!job.done} busyLabel="同步中…" disabled={busy||saving||!data} onClick={()=>sync(true)}>同步 / 继续广告报表</SyncButton></section>
  {data?.canSchedule&&<AdTiming shops={data.connections} store={store} alerts={data.scheduleAlerts||[]}/>}
  <label className="checkbox ads-auto"><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/>自动更新 · 每 2 小时</label>
  <p className="muted-text">{data?.window.from} — {data?.window.to} · 莫斯科时间 · RUB</p>
  {busy&&<div className="notice neutral" role="status">{progress}</div>}{message&&!busy&&<div className="notice neutral" role="status">{message}</div>}{error&&<IssueFold dataIssue label="异常"><div className="notice error" role="alert">{error}</div></IssueFold>}
  <section className="ads-connections">{connections.map((s)=><article className="panel" key={s.id}><div className="ads-connection-head"><b>{s.name}</b><span className={'badge '+(s.error||s.issues?.length?'amber':s.configured?'blue':'gray')}>{s.rateLimited?'已限流，稍后重试':s.error?'同步失败':s.issues?.length?'部分报表待核实':s.status==='running'?'正在生成':s.configured?'已配置广告接口':'未配置'}</span></div><p>{s.lastSuccessAt?`最近成功同步　${new Date(s.lastSuccessAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}`:'最近成功同步　暂无记录'}{s.status==='running'?` · 商品报告 ${s.completed}/${s.total}`:''}</p>{s.fallback&&<p>显示上次成功报表</p>}{s.retryAt&&s.retryAt>Date.now()&&<p>可重试时间：{new Date(s.retryAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</p>}{s.error&&<details className="ads-diagnostic"><summary>同步详情</summary><p>{s.error}</p></details>}{s.partialErrors?.length>0&&<p className="form-error">部分报表未完成：{s.partialErrors.join('；')}</p>}{s.issues?.length>0&&<details className="ads-diagnostic"><summary>查看诊断信息</summary>{s.issues.map((issue,i:number)=><p key={i}>{issue.code} · {new Date(issue.at).toLocaleString('zh-CN')}<br/>{issue.diagnostic}</p>)}</details>}<div className="ads-connection-actions">{s.configured&&<SyncButton className="text-button" running={busy&&job.shop===s.id} progress={job.part} success={!!job.done&&job.shop===s.id} busyLabel="同步中" disabled={busy||saving} onClick={()=>sync(s.issues?.length>0,s.id,s.issues?.length>0)}>{s.issues?.length?'重试失败报表':'同步此店铺'}</SyncButton>}<button className="text-button" onClick={onManage}>管理 API</button></div></article>)}</section>
  <div className="scope-bar work-filter-surface"><div><b>评估数据来源</b></div><div className="scope-switch" role="group" aria-label="广告报表类型">{([['campaigns','活动日报'],['products','货号效果'],['allPromotion','全商品推广（CPO）']] as const).map(([key,label])=><button key={key} aria-pressed={view===key} onClick={()=>{setView(key);setQuery('');setOnlyRisk(false);}}>{label}</button>)}</div></div>
  <details className="operation-details"><summary>报表口径</summary><p>加购率＝加购量 ÷ 点击量。缺少数据或点击量为零时显示“—”。</p><p>{view==='campaigns'?'活动日报用于总花费和流量监控。CPO / CPM 的日报归因可能不完整，订单和 ROAS 暂不用于效果判断；请切到专用报表。':view==='products'?'显示 CPC 商品和 CPO 选品的专用报表，使用货号。CPO 附带的 CPC 字段不重复计入；未提供曝光与点击时显示“—”。全商品推广无法拆到货号，不包含在本表。':'全商品 CPO 专用报表给出整店推广花费、订单和归因销售额。接口未返回货号，不按销量猜测分摊。与活动日报存在重叠，不将两张表相加。'}</p></details>
  {view==='allPromotion'&&rows.some(r=>r.reportEmpty)&&<IssueFold dataIssue label="异常"><div className="notice neutral">{rows.filter(r=>r.reportEmpty).map(r=>r.store).join('、')}：Ozon 专用报表无明细，已核对同期全商品推广日报花费为 0 ₽；归因订单及销售额暂不评估。其他广告类型的花费请切换到“活动日报”或“货号效果”。</div></IssueFold>}
  <section className="metrics" style={{gridTemplateColumns:"repeat(auto-fit, minmax(min(100%, 175px), 1fr))"}}><MetricGlass><span>广告花费</span><strong>{fmt(total.spend)}<small>₽</small></strong><p>当前报表与筛选 · 已取得记录</p></MetricGlass><MetricGlass><span>{view==='campaigns'?'曝光':'归因销售额'}</span><strong>{fmt(view==='campaigns'?total.views:total.revenue)}<small>{view==='campaigns'?'次':'₽'}</small></strong><p>{view==='campaigns'?'不代表独立访客':'平台归因，不等于净收入'}</p></MetricGlass><MetricGlass><span>{view==='campaigns'?'点击':'ROAS / ACOS'}</span><strong>{view==='campaigns'?fmt(total.clicks,0):fmt(ratio.roas)}<small>{view==='campaigns'?'次':'倍'}</small></strong><p>{view==='campaigns'?`CTR ${pct(ratio.ctr)}`:`ACOS ${pct(ratio.acos)} · 按合计金额计算`}</p></MetricGlass><MetricGlass><span>加购率</span><strong>{pct(ratio.cartRate)}</strong><p>加购 {fmt(total.carts,0)} 次 · 按合计点击量计算</p></MetricGlass><MetricGlass><span>需要关注</span><strong className="orange-text">{rows.filter(warning).length}<small>条</small></strong><p>按门槛与库存风险判断</p></MetricGlass></section>
  {view==='campaigns'&&<section className="panel ads-trend"><div className="panel-head"><div><h2>每日广告花费</h2></div><span>₽</span></div>{connections.some((s)=>s.at)?<div className="ads-bars">{trend.map(r=><div key={r.date} title={`${r.date} · ${fmt(r.spend)} ₽`}><b>{fmt(r.spend,0)}</b><div><span style={{height:Math.max(1,(r.spend||0)/max*100)+'%'}}/></div><small>{r.date.slice(5)}</small></div>)}</div>:<p className="muted-text ads-empty">同步后展示真实花费趋势。</p>}</section>}
  <section className="panel"><div className="panel-head"><div><h2>{view==='campaigns'?'广告活动监控':view==='products'?'货号广告效果':'全商品推广效果'} <span className="count">{rows.length}</span></h2></div><LiquidButton className="button small" disabled={!rows.length} onClick={exportCsv}>导出广告清单</LiquidButton></div><div className="table-controls work-filter-surface">{view==='products'&&<SkuCategoryFilter value={category} onChange={setCategory}/>}<input aria-label="搜索广告或货号" placeholder="搜索店铺、广告活动或货号" value={query} onChange={e=>setQuery(e.target.value)}/><label className="checkbox"><input type="checkbox" checked={onlyRisk} onChange={e=>setOnlyRisk(e.target.checked)}/>仅看风险提醒</label></div><div className="table-scroll"><table className="ads-table"><thead><tr><th>{view==='products'?'货号 / 商品':'广告活动 / 范围'}</th>{view==='products'&&<th>分类</th>}<th>店铺 / 类型</th><th className="num">花费 ₽</th>{view==='campaigns'&&<th className="num">上周期花费 ₽</th>}<th className="num">曝光 / 点击</th><th className="num">CTR / CPC</th><th className="num">加购量 / 加购率</th><th className="num">归因订单 / 销售额 ₽</th><th className="num">ROAS / ACOS</th>{view==='products'&&<th className="num">当前 FBO 库存</th>}<th>评估 / 建议</th></tr></thead><tbody>{rows.slice((currentPage-1)*20,currentPage*20).map(r=><tr key={r.id} onClick={()=>setDetail(r)} tabIndex={0} onKeyDown={e=>{if(e.key==='Enter'&&e.target===e.currentTarget)setDetail(r);}}><td><b>{r.offer||r.title}</b><small title={r.name}>{r.name||r.state?.replace('CAMPAIGN_STATE_','')||'整店推广'}</small></td>{view==='products'&&<td>{categories.label(r.storeId,r.mapped?r.offer:'',r.skus)}</td>}<td>{r.store}<small>{r.payment}</small></td><td className="num"><b>{fmt(r.spend)}</b></td>{view==='campaigns'&&<td className="num">{fmt(r.previousSpend)}</td>}<td className="num">{fmt(r.views,0)}<small>{fmt(r.clicks,0)} 点击</small></td><td className="num">{pct(r.ctr)}<small>{fmt(r.cpc)} ₽</small></td><td className="num">{fmt(r.carts,0)}<small>{pct(r.cartRate)}</small></td><td className="num">{r.reportEmpty?'无明细':r.attribution===false?'待核对':fmt(r.orders,0)}<small>{r.reportEmpty?'—':r.attribution===false?'请看专用报表':fmt(r.revenue)}</small></td><td className="num">{r.attribution===false?'—':fmt(r.roas)}<small>{r.reportEmpty?'暂不评估':r.attribution===false?'归因不完整':pct(r.acos)}</small></td>{view==='products'&&<td className="num">{fmt(r.stock?.available,0)}<small>{r.stock?.stale?'库存已过期':r.stock?`${fmt(r.stock.coverage,1)} 天覆盖`:'无库存匹配'}</small></td>}<td><div className="ads-flags">{r.flags.map((f)=><span key={f.code} className={'badge '+f.color}>{f.label}</span>)}</div><small className="ads-advice">{r.flags[0]?.advice}</small></td></tr>)}</tbody></table></div>{!rows.length&&<div className="empty"><h3>{data?'暂无匹配的广告记录':'正在读取广告配置'}</h3><p>请检查筛选条件或同步广告。</p></div>}<div className="table-foot"><span>共 {rows.length} 条</span><div><button disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>上一页</button><span>{currentPage} / {Math.max(1,Math.ceil(rows.length/20))}</span><button disabled={currentPage*20>=rows.length} onClick={()=>setPage(currentPage+1)}>下一页</button></div></div></section>
  <details className="operation-details"><summary>广告指标与归因口径</summary><p>ROAS 为归因销售额除以花费，ACOS 为花费除以归因销售额。各比率均按筛选后的合计数计算，分母为零或缺失时显示“—”。</p><p>近期订单可能延迟归因，跨活动汇总可能重复。广告前贡献毛利率应扣除采购、佣金和履约等变动成本。</p><a href="https://docs.ozon.ru/api/performance/" target="_blank" rel="noreferrer">Ozon Performance API 文档</a></details>
  {config&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="广告接口配置"><div className="modal-head"><h2>{config.name} · 广告接口</h2><button disabled={saving} onClick={()=>setConfig(null)} aria-label="关闭广告配置">×</button></div><form onSubmit={connect}><div className="form-grid"><label className="full">Performance Client ID<input required value={credentials.client_id} onChange={e=>setCredentials({...credentials,client_id:e.target.value})} placeholder="…@advertising.performance.ozon.ru"/></label><label className="full">Client Secret<input type="password" autoComplete="new-password" required={!config.configured} value={credentials.client_secret} onChange={e=>setCredentials({...credentials,client_secret:e.target.value})} placeholder={config.configured?'留空保留原 Secret':'填写广告接口 Secret'}/></label></div><p className="muted-text">填写本店 Performance API 凭据。ID 支持粘贴邮箱链接。</p>{error&&<p className="form-error">{error}</p>}<div className="modal-actions"><LiquidButton type="button" className="button" disabled={saving} onClick={()=>setConfig(null)}>取消</LiquidButton><LiquidButton className="button primary" disabled={saving}>{saving?'验证中…':'验证并保存'}</LiquidButton></div></form></section></div>}
  {rulesOpen&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="广告评估阈值"><div className="modal-head"><h2>广告评估阈值</h2><button disabled={saving} onClick={()=>setRulesOpen(false)} aria-label="关闭广告阈值">×</button></div><div className="form-grid">{([['maxAcos','ACOS 上限（%）',1,1000],['minSpend','最少评估花费（₽）',1,10000000],['minClicks','CPC 最少点击量',1,1000000],['stockDays','库存覆盖预警（天）',1,365]] as const).map(([key,label,min,max])=><label key={key}>{label}<input type="number" min={min} max={max} value={draft[key]} onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})}/></label>)}<label className="full">广告前贡献毛利率（选填，%）<input type="number" min="0.01" max="100" step="0.01" value={draft.margin??''} placeholder="留空则不评估盈利线" onChange={e=>setDraft({...draft,margin:e.target.value===''?null:Number(e.target.value)})}/></label></div><p className="muted-text">CPC 同时使用花费和点击门槛，CPO 仅使用花费门槛。</p>{error&&<p className="form-error">{error}</p>}<div className="modal-actions"><LiquidButton className="button" disabled={saving} onClick={()=>setRulesOpen(false)}>取消</LiquidButton><LiquidButton className="button primary" disabled={saving} onClick={saveRules}>保存评估规则</LiquidButton></div></section></div>}
  {detail&&data&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="广告效果详情"><div className="modal-head"><h2>{detail.offer||detail.title}</h2><button onClick={()=>setDetail(null)} aria-label="关闭广告详情">×</button></div><p>{detail.store} · {detail.payment} · {data.window.from} — {data.window.to}</p>{detail.reportEmpty&&<p className="notice neutral">专用报表已确认无明细。花费取自同周期全商品推广活动日报，归因订单和销售额保持未知。</p>}<dl>{[['花费',fmt(detail.spend)+' ₽'],['归因销售额',detail.attribution===false?'待核对':fmt(detail.revenue)+' ₽'],['ROAS',detail.attribution===false?'—':fmt(detail.roas)],['ACOS',detail.attribution===false?'—':pct(detail.acos)],['加购量',fmt(detail.carts,0)],['加购率',pct(detail.cartRate)],['CVR',detail.attribution===false?'—':pct(detail.cvr)],['CPA',detail.attribution===false?'—':fmt(detail.cpa)+' ₽']].map(([key,value])=><div key={key} className="ads-detail-row"><dt>{key}</dt><dd>{value}</dd></div>)}</dl>{detail.flags.map((f)=><div className="notice neutral" key={f.code}><b>{f.label}</b> · {f.advice}</div>)}<p className="muted-text">数据读取于 {new Date(detail.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}。建议仅供人工复核，不会自动调整广告。</p></section></div>}
 </div>;
}
