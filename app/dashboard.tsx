'use client';
import {latestRead,wasCancelled} from './request-control';
import type {StoreDraft} from './dashboard-dialogs';
import type {DashboardData,InventoryRow} from '../lib/inventory-types';
import {LiveOzon} from './live-ozon';
import {DashboardSidebar} from './dashboard-sidebar';
import {DashboardHeader} from './dashboard-header';
import {InventoryPanel} from './inventory-panel';
import {StrategyPage} from './strategy-page';
import {DashboardDialog,InventoryDetail,useStockDetail} from './dashboard-dialogs';
import {useInventoryFilters} from './use-inventory-filters';
import {fmt,humanTime,statuses,isAlert} from './inventory-display';
import {MergeTabs} from './merge-tabs';
import {groups,localMerge,operations,parentView,stockViews} from './operations-merge';
import {IssueArea,IssueFold} from "./issue-fold";


import {LiquidButton, ScopeLens} from './liquid-controls';
import {clusterLabel} from '../lib/cluster-label';
import {useState,useEffect,useLayoutEffect,useRef,useMemo,useCallback} from 'react';
import {TriangleAlert,RefreshCw,ArrowUpRight,Plus,X,Check,Activity,Trash2,Pencil} from 'lucide-react';
import {Settings} from '../lib/model';
import {PlansPanel,PlanForm} from './replenishment';

import {OrderSheet,StoppedPanel,StopForm} from './operations';

import {InactivityPanel} from './inactivity';
import {OrderMonitor} from './order-monitor';
import {ReturnsPanel} from './returns-panel';
import {SkuCategoryManager} from './sku-category-manager';
import {useSkuCategories} from './sku-category-context';
import {PricesPanel} from './prices';
import './strategy.css';
import './workspace-frame.css';
import {AccountPermissionsPanel} from './account-permissions';
import {PageVisit} from './page-visit';
import {syncSettingsAddress} from '../lib/visit-navigation';
import {AdvertisingPanel} from './advertising';
import type {ViewScope} from '../lib/scope';
async function api<T={busy?:boolean;cooldown?:boolean;ok?:boolean;message?:string}>(path:string,body?:unknown,signal?:AbortSignal):Promise<T> {const r=await fetch('/api/'+path,{signal,method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});const data=await r.json() as T & {error?:string;retryAt?:string};if(!r.ok)throw Object.assign(new Error(data.error||'请求失败'),{status:r.status,retryAt:data.retryAt});return data;}
import {DailySales} from './daily-sales';
import {NativeReport} from './native-report';
import {useWorkbench,scopedData,routeId,empty,type Choice} from './workbench-scope';
const demoContext={csrf:'',items:[],ver:-1,bizCalendar:{}};
export default function Dashboard({accessLogVisible,email,loginAdmin}:{accessLogVisible:boolean;email:string;loginAdmin:boolean}) {
  const [compactNav,setCompactNav]=useState(()=>{try{return localStorage.getItem('kroom:compact-nav')==='1'}catch{return false}});
  function toggleNav(){
    setCompactNav(!compactNav);
    try{localStorage.setItem('kroom:compact-nav',compactNav?'0':'1');}catch{/* Storage may be disabled. Keep the in-memory preference or default. */}
  }
  const [data,setData]=useState<DashboardData|null>(null),[view,setView]=useState('overview'),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(''),[modal,setModal]=useState(''),[editStore,setEditStore]=useState<StoreDraft>({});
  const categories=useSkuCategories();
  const [merged,setMerged]=useState(false);
  const [railHidden,hideRail]=useState(false);
  // Tool tabs share the monitor's store scope, sync target and visit permissions.
  const tab=view==='orderTools'?'finance':view==='adTools'?'advertising':view==='returnTools'?'returns':view;
  const tool=view!==tab;
  const stageRef=useRef<HTMLDivElement>(null);
  const group=groups.find(g=>g.items.some(([id])=>id===parentView(view)))??groups[0];
  const combinedStock=merged&&tab==='overview';
  const reporting=merged&&Object.hasOwn(operations,tab);
  const sampleMode=false;
  const business=useWorkbench(merged&&!sampleMode,data?.stores||[]);
  const loggedIn=!!business.ctx;
  const accountEmail=email.endsWith('@sites.test')?'':email;
  const opsShop=business.choice.shop;
  const preview=sampleMode&&!loggedIn;
  const adminPage=['fees','opsStores','dataCenter','accounts','strategy'].includes(tab);
  const viewData=useMemo(()=>merged&&loggedIn?scopedData(data,business.matches,opsShop):data,[data,business.matches,opsShop,merged,loggedIn]);
  const {detail,setDetail,openDetail,closeDetail}=useStockDetail(data);
  useEffect(()=>{
    const el=stageRef.current;
    if(!el||typeof el.animate!=='function')return;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    el.getAnimations().forEach(a=>{if(a.id==='view-stage')a.cancel();});
    const anim=el.animate([
      {opacity:0.32,transform:'translate3d(0,12px,0)'},
      {opacity:1,transform:'translate3d(0,0,0)'}
    ],{duration:340,easing:'cubic-bezier(0.32,0.72,0,1)'});
    anim.id='view-stage';
  },[tab,tool]);
  const inventory=useInventoryFilters(tab,data,viewData,categories);
  const {store,setStore,setCluster,setQuery,setStatus,scope,changeScope:selectScope,
    picked,setPicked,orderOpen,setOrderOpen,stopProduct,setStopProduct,rows,
    sorted,settings,selectedStores,setPage}=inventory;
  function changeScope(value:ViewScope){selectScope(value);setDetail(null)}
  function setOpsShop(shop:string){changeScopeFilters({...empty,shop})}
  function changeScopeFilters(next:Choice){
    business.set(next);
    const found=(data?.stores||[]).filter((s)=>s.name===next.shop&&s.enabled);
    setStore(next.shop?(found.length===1?found[0].id:'unmatched'):'all');
    setCluster('all');setPage(1);setPicked([]);
  }
  useEffect(()=>{
    if(!merged)return;
    const follow=()=>selectView(routeId(location.hash.slice(1)));
    window.addEventListener('hashchange',follow);
    return ()=>window.removeEventListener('hashchange',follow)
  },[merged]);
  const mainOffset=useRef<number|null>(null);
  useLayoutEffect(()=>{
    if(!merged)return;
    const main=document.querySelector<HTMLElement>('.merge-shell>.main');
    if(!main)return;
    const previous=mainOffset.current;
    const running=main.getAnimations().find(a=>a.id==='rail-reflow');
    const shift=running?new DOMMatrix(getComputedStyle(main).transform).m41:0;
    running?.cancel();
    mainOffset.current=main.offsetLeft;
    if(previous===null||matchMedia('(prefers-reduced-motion: reduce), (max-width:768px)').matches)return;
    const dx=previous-main.offsetLeft+shift;
    if(dx)main.animate([{transform:'translateX('+Math.max(-20,Math.min(20,dx))+'px)'},{transform:'none'}],
      {id:'rail-reflow',duration:160,easing:'cubic-bezier(.2,.76,.24,1)'});
  },[compactNav,railHidden,merged]);
  const [narrowScreen,setNarrowScreen]=useState(false);
  const [lastTabs,remember]=useState<Record<string,string>>({});
  useEffect(()=>{
    const narrow=window.matchMedia('(max-width:768px)');
    const adapt=()=>{setNarrowScreen(narrow.matches);hideRail(narrow.matches)};
    adapt();narrow.addEventListener('change',adapt);
    return ()=>narrow.removeEventListener('change',adapt);
  },[]);
  useEffect(()=>{
    if(railHidden||!merged||!narrowScreen)return;
    const main=document.querySelector<HTMLElement>('.merge-shell>.main');
    const nav=document.getElementById('workbench-nav');
    if(!main||!nav)return;
    main.inert=true;
    (nav.querySelector<HTMLButtonElement>('button[aria-current=page]')||nav.querySelector<HTMLButtonElement>('button'))?.focus({preventScroll:true});
    function dismiss(e:KeyboardEvent){if(e.key==='Escape'&&!document.querySelector('dialog[open],.modal-backdrop'))hideRail(true)}
    window.addEventListener('keydown',dismiss);
    return ()=>{main.inert=false;window.removeEventListener('keydown',dismiss);main.querySelector<HTMLButtonElement>('.merge-rail')?.focus({preventScroll:true})}
  },[merged,railHidden,narrowScreen]);
  function selectView(id:string){
    if(window.matchMedia('(max-width:768px)').matches)hideRail(true);
    if(id==='stores')id='opsStores';
    if(id==='sku-categories')id='skuReport';
    setView(id);
    setError('');
    setMessage('');
    const entry=groups.find(g=>g.items.some(([key])=>key===parentView(id)));
    if(entry)remember(old=>({...old,[entry.title]:id}));
    window.scrollTo(0,0);
  }
  const [navigationReady,setNavigationReady]=useState(false);
  useEffect(()=>{
    let active=true;
    function initialize(){
      if(!active)return;
      if(localMerge()){
        document.documentElement.dataset.theme='light';
        document.documentElement.dataset.material='solid';
        setMerged(true);
        const hash=window.location.hash.slice(1);
        selectView(routeId(hash));
      }else if(window.location.hash==='#accounts')setView('accounts');
      setNavigationReady(true);
    }
    // Resolve the client-only route after hydration, once per live mount.
    queueMicrotask(initialize);
    return ()=>{active=false};
  },[]);
  useEffect(()=>{
    if(navigationReady&&merged){
      window.history.replaceState(window.history.state,'','#'+view);
      return;
    }
    if(navigationReady)syncSettingsAddress(tab,window.location,window.history);
  },[view,tab,navigationReady,merged]);
  const [planRow,setPlanRow]=useState<InventoryRow|null>(null);
  const syncing=useRef(false),dataRef=useRef<DashboardData|null>(null);
  const loadSequence=useRef(0);
  const returnsCache=useRef(new Map());
  const [allSyncIssues,setSyncIssues]=useState<{storeId:string;part:string;text:string;until?:number}[]>([]);
  const syncIssues=allSyncIssues.filter(i=>store==='all'||store===i.storeId);
  const [issueTick,tickIssue]=useState(0);
  const nextExpiry=Math.min(...syncIssues.map(i=>i.until??0).filter(t=>t>Date.now()));
  const limitedStock=syncIssues.some(i=>(i.until??0)>Date.now());
  const cachedStock=syncIssues.length>0&&syncIssues.every(i=>i.until);
  useEffect(()=>{
    if(Number.isFinite(nextExpiry)){
      const timer=setTimeout(()=>tickIssue(n=>n+1),Math.min(2147483647,nextExpiry-Date.now()+50));
      return ()=>clearTimeout(timer);
    }
  },[nextExpiry,issueTick]);
  const inventoryTab=(!reporting||combinedStock)&&!(merged&&tab==='stores')&&!['advertising','prices','finance','returns','accounts','strategy','sku-categories'].includes(tab);
  const [notification,setNotification]=useState(false);const notified=useRef(new Set<string>());
  const [dashboardReads]=useState(latestRead);
  const load=useCallback(async()=>{
    const sequence=++loadSequence.current;
    try{
      const snapshot=await dashboardReads.run(signal=>api<DashboardData>('dashboard',undefined,signal));
      if(sequence!==loadSequence.current)return dataRef.current;
      dataRef.current=snapshot;setData(snapshot);setError('');
      return snapshot;
    }catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));
      if(!wasCancelled(cause)&&sequence===loadSequence.current)setError(e.message);
      return null;
    }
  },[dashboardReads]);
  const [syncProgress,setSyncProgress]=useState<number>(),[syncDone,setSyncDone]=useState(false);
  async function sync(id?:string,force=false,changed?:string[]){
    if(syncing.current)return;syncing.current=true;setBusy(true);setSyncProgress(undefined);setSyncDone(false);
    const problems:typeof syncIssues=[];let pending=false,inventoryUpdated=false;
    try{
      const d=changed?dataRef.current:await load();if(!d)return;
      const stores=d.stores.filter((s)=>s.enabled&&(!id||s.id===id));
      const parts=Object.entries({inventory:'库存',recent:'近期销量',comparison:'同期销量',advice:'昨日建议'});
      const tasks:{s:{id:string;name:string};part:string;label:string}[]=stores.flatMap((s)=>parts
        .filter(([part])=>s.health?.[`${part}RetryAt`]>Date.now()?false:
          force&&!!s.health?.[`${part}Error`]||s.autoParts?.includes(part)&&(!changed||changed.includes(part)))
        .map(([part,label])=>({s,part,label})));
      const requested=tasks.length>0;
      for(const [index,{s,part,label}] of tasks.entries()){
          setSyncProgress(tasks.length>1?index/tasks.length:undefined);
          setProgress(s.name+' · '+label);
          try{const result=await api('sync',{id:s.id,part,force});if(result.busy||result.cooldown)pending=true;if(part==='inventory'&&result.ok)inventoryUpdated=true;}
          catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));problems.push({storeId:s.id,part,text:s.name+' · '+label+'：'+e.message,until:Date.parse('retryAt' in e&&typeof e.retryAt==='string'?e.retryAt:'')||undefined});}
      }
      if(requested){
        const refreshed=await load();
        setSyncDone(!!refreshed&&!pending&&!problems.length);
      }
      if(inventoryUpdated)void categories.refreshInBackground();
      if(requested)setSyncIssues(old=>[
        ...old.filter(i=>!tasks.some(({s,part})=>i.storeId===s.id&&i.part===part)),
        ...problems
      ]);
      const waits=stores.flatMap((s)=>parts.flatMap(([part,label])=>s.health?.[`${part}RetryAt`]>Date.now()?
        [s.name+' · '+label+' '+new Date(s.health[`${part}RetryAt`]).toLocaleString('zh-CN')+' 可重试']:[]));
      if(!problems.length&&force)setMessage(waits.length?'冷却中 · '+waits.join('，'):pending?'已有任务或接口冷却中':requested?'同步完成':'已复用最近成功数据');
    }finally{syncing.current=false;setBusy(false);setProgress('');}
  }
  useEffect(()=>{
    let disposed=false;
    queueMicrotask(()=>{if(!disposed&&(!merged||loggedIn))void load()});
    return ()=>{disposed=true;dashboardReads.cancel()};
  },[business.ctx?.revision,dashboardReads,load,merged,loggedIn]);
  useEffect(()=>{if(!message)return;const t=setTimeout(()=>setMessage(''),5000);return()=>clearTimeout(t);},[message]);
  useEffect(()=>{if(!notification||!data)return;const currentRows=scope==='store'?data.aggregatedRows||[]:data.rows;
    for(const row of currentRows)if(row.plannedInbound>0)for(const risk of ['out','urgent','low'])notified.current.delete(row.id+'|'+risk);
    for(const r of currentRows.filter(isAlert)){const k=r.id+'|'+r.status;if(!notified.current.has(k)){notified.current.add(k);new Notification('Ozon 补货提醒',{body:`${r.store} · ${clusterLabel(r.cluster)} · 货号 ${r.offer}：${statuses[r.status][0]}，建议 ${fmt(r.quantity)} 件`});}}},[data,notification,scope]);
  const [strategyEpoch,resetStrategy]=useState(0);
  async function saveSettings(draft:Settings,expectedUpdatedAt:string|null|undefined){
    try{
      const previous=dataRef.current?.range;
      await api('settings',{...draft,expectedUpdatedAt});
      const updated=await load();if(updated)resetStrategy(n=>n+1);setMessage('补货策略已保存');
      const changed=(['recent','comparison'] as const).filter(p=>JSON.stringify(previous?.[p])!==JSON.stringify(updated?.range?.[p]));
      if(updated&&changed.length)void sync(undefined,false,changed);
    }catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));if('status' in e&&e.status===409){
        const fresh=await load();
        if(fresh)resetStrategy(n=>n+1);
        setError(fresh?'补货策略已被他人或后台更新，已刷新为最新版本，请核对后重新保存':'补货策略已更新，刷新失败，请重新加载');
      }else setError(e.message);}
  }
  async function storeAction(action:string,s:StoreDraft){
    try{
      if(action==='delete'&&!confirm(`移除 ${s.name} 的接口配置？`))return;
      const result=await api('stores',{...s,action});
      await load();
      if(action==='save'||action==='delete')void categories.refreshInBackground(true);
      if(action==='save')setModal('');
      setMessage(result.message||'店铺配置已更新');
    }catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));setError(e.message);}
  }
  if(!navigationReady)return <div role="status" aria-label="加载工作台" className="workbench-boot-skeleton"><div className="skel-rail"/><div className="skel-main"><div className="skel-bar"/><div className="skel-cards"><div className="skel-card"/><div className="skel-card"/><div className="skel-card"/><div className="skel-card"/></div></div></div>;
  return <div className={merged?"app-shell merge-shell":"app-shell"} data-rail-hidden={merged&&railHidden} data-compact-nav={compactNav&&!(merged&&narrowScreen)}>{merged&&!railHidden&&<button className="rail-scrim" aria-label="关闭导航" onClick={()=>hideRail(true)}/>}<PageVisit module={navigationReady?tab:null}/>
    <DashboardSidebar merged={merged} railHidden={railHidden} compactNav={compactNav} narrowScreen={narrowScreen}
      group={group} lastTabs={lastTabs} tab={tab} scope={scope} accountEmail={accountEmail}
      storeCount={data?.stores.length??0} alertCount={rows.filter(isAlert).length}
      generatedAt={business.ctx?.synced} reload={business.reload}
      hideRail={hideRail} toggleNav={toggleNav} selectView={selectView} setView={setView}/>
    <div className="main">
      <main className="content" data-view={tab}><IssueArea>
      <DashboardHeader merged={merged} railHidden={railHidden} tab={tab} view={parentView(view)} group={group}
        scope={scope} accessLogVisible={accessLogVisible} loginAdmin={loginAdmin} business={business}
        showScope={loggedIn&&!adminPage&&!preview} showSync={!merged&&inventoryTab&&!combinedStock}
        busy={busy} syncDone={syncDone} syncProgress={syncProgress}
        selectView={selectView} changeScopeFilters={changeScopeFilters}
        onToggleRail={()=>{if(railHidden&&compactNav&&!narrowScreen)toggleNav();hideRail(!railHidden)}}
        onSync={()=>sync(store==='all'?undefined:store,true)}/>
      <div ref={stageRef} className="view-stage">
      {loggedIn&&merged&&<LiveOzon stores={data?.stores} tab={tab} refresh={()=>{business.reload();void load()}}/>}
      {loggedIn&&merged&&tab==='sales'&&<DailySales shop={opsShop} matches={business.matches} onRefresh={load}/>}
      {combinedStock&&<div className="stock-section"><h2>快照与货值</h2>
        <button className="button" onClick={()=>document.getElementById('cluster-stock')?.scrollIntoView({block:'start'})}>集群库存 ↓</button></div>}
      {merged&&reporting&&(!tool||!loggedIn)&&(
       preview||loggedIn
        ? tab!=='skuReport'&&<NativeReport key={adminPage||preview?tab+'-'+business.ctx?.revision:'analytics'} ctx={business.ctx||demoContext}
            choice={adminPage||preview?empty:business.choice} tab={preview?'sample':tab}
            reload={business.reload} go={selectView} registry={()=>{void load();void categories.refreshInBackground(true)}}/>
        : (business.status==='error'?<button className="button" onClick={business.reload}>重新连接运营后台</button>:
          business.status==='loading'?<div role="status">正在加载…</div>:<a href="/auth/login">重新登录</a>)
      )}
      {tab==='inactivity'&&<section className="scope-bar work-filter-surface"><ScopeLens scope={scope} onChange={changeScope}/></section>}
      {parentView(tab)==='clusters'&&<div className="stock-views">
        <MergeTabs label="库存与补货" items={stockViews} active={tab} onSelect={selectView}/>
      </div>}
      {merged&&inventoryTab&&<div id="cluster-stock" className="merge-stamps">
        {combinedStock&&<h2>集群库存</h2>}
        <span>最近库存快照 · {humanTime(selectedStores.flatMap(s=>s.at?[s.at]:[]).sort().at(-1))}（北京时间） · {inventory.activeCount}/{selectedStores.length} 家库存有效</span>
        {!combinedStock&&<button onClick={()=>selectView('overview')}>查看库存总览 →</button>}
      </div>}
      {error&&<IssueFold label="异常" plain={error.startsWith("补货策略已")}><div className="notice error" role="alert"><span>{error==='UNAUTHORIZED'?'请先登录后再访问。':error}</span><button onClick={()=>setError('')} aria-label="关闭错误"><X size={15}/></button></div></IssueFold>}
      {inventoryTab&&syncIssues.length>0&&<IssueFold dataIssue label="同步异常"><div className="notice error" role="alert"><div><strong>{limitedStock?'已限流，稍后重试':cachedStock?'上次数据已保留 · 可重试':'库存与销量同步失败 · 请重试'}</strong>{syncIssues.map((line,i)=><p key={i}>{line.until&&line.until<=Date.now()?line.text.split('：')[0]+' · 冷却结束':line.text}{line.until&&line.until>Date.now()?' · '+new Date(line.until).toLocaleString('zh-CN')+' 可重试':''}</p>)}</div><button onClick={()=>setSyncIssues(old=>old.filter(i=>store!=='all'&&i.storeId!==store))} aria-label="关闭同步提示"><X size={15}/></button></div></IssueFold>}
      {busy&&inventoryTab&&<div className="notice neutral"><span className="sync-rotor" aria-hidden="true"><RefreshCw size={15}/></span><span>同步中 · {progress}</span></div>}
      {(!reporting||combinedStock)&&tab!=='stores'&&tab!=='plans'&&tab!=='stopped'&&tab!=='inactivity'&&tab!=='advertising'&&tab!=='prices'&&tab!=='finance'&&tab!=='returns'&&tab!=='accounts'&&tab!=='strategy'&&tab!=='sku-categories'&&<InventoryPanel
        inventory={inventory} tab={tab} data={data} loggedIn={loggedIn} constrained={business.constrained}
        categories={categories} changeScope={changeScope} changeScopeFilters={changeScopeFilters}
        setOpsShop={setOpsShop} selectView={selectView} openDetail={openDetail} setModal={setModal}
      />}
      {(!merged||loggedIn&&tool)&&tab==='finance'&&<OrderMonitor matches={business.matches} stores={viewData?.stores||[]}/>}
      {(!merged||loggedIn&&tool)&&tab==='returns'&&<ReturnsPanel matches={business.matches} cache={returnsCache.current} stores={viewData?.stores||[]}/>}
      {tab==='prices'&&<PricesPanel scopeKey={JSON.stringify(business.choice)} shop={opsShop} setShop={setOpsShop} matches={loggedIn?business.matches:undefined} stores={data?.stores||[]}/>}
      {(merged?tab==='skuReport'&&loggedIn:tab==='sku-categories')&&<SkuCategoryManager key={data?.generatedAt} matches={loggedIn?business.matches:undefined} />}
      {!merged&&['accounts','strategy'].includes(tab)&&<nav className="merge-tabs" aria-label="设置">
        {group.items.filter(([id])=>id!=='fees').map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>selectView(id)}>{label}</button>)}
      </nav>}
      {tab==='strategy'&&(data?.settings
        ? <StrategyPage key={strategyEpoch} updatedAt={data.settingsUpdatedAt} settings={settings} rows={data.rows||[]} loggedIn={loggedIn} reload={load} save={saveSettings}/>
        : !error&&<p role="status">正在读取补货策略…</p>)}
      {tab==='accounts'&&<AccountPermissionsPanel/>}
      {(!merged||loggedIn&&tool)&&tab==='advertising'&&<AdvertisingPanel matches={business.matches} onManage={()=>selectView('opsStores')} inventoryVersion={data?.generatedAt}/>}
      {tab==='inactivity'&&<InactivityPanel scope={scope} data={viewData} onRefresh={load} onDetail={openDetail}/>}
      {tab==='stopped'&&<StoppedPanel data={viewData} onRefresh={async()=>{await load();}}/>}
      {tab==='plans'&&<PlansPanel category={inventory.category} setCategory={inventory.setCategory} data={viewData} onDetail={openDetail} onRefresh={async()=>{await load();}}/>}
      {tab==='stores'&&<><div className="section-title"><div><h2>已配置的店铺 <span className="count">{data?.stores.length||0}</span></h2></div><LiquidButton className="button primary" onClick={()=>{setEditStore({name:'',client_id:'',api_key:'',enabled:true});setModal('store');}}><Plus size={16}/>添加店铺</LiquidButton></div><div className="store-grid">{data?.stores.map((s,i:number)=><article className="panel store-card" key={s.id}><div className="store-card-top"><span className={'store-avatar color-'+i%5}>{s.name.slice(0,1)}</span><div><h3>{s.name}</h3><small>Client ID · {s.client_id}</small></div><span className={'badge '+(!s.enabled?'gray':s.at&&!s.stale&&!s.health.inventoryError?'blue':'amber')}><i/>{!s.enabled?'已停用':s.at&&!s.stale&&!s.health.inventoryError?'已连接':'待验证'}</span></div><div className="connection-line"><span>Seller API Key</span><b>{s.keyConfigured?'•••• •••• •••• 已配置':'尚未配置'}</b></div><div className="connection-line"><span>库存最近成功同步</span><b>{humanTime(s.at)}</b></div><div className="connection-line"><span>销量 / 同期覆盖</span><b>{s.salesAt?'已获取':'待获取'} / {s.comparisonAt?'已获取':'待获取'}</b></div>{Object.entries(s.health).filter(([k])=>k.endsWith('Error')).map(([k,v])=><div className="store-error" key={k}><TriangleAlert size={14}/><span>{s.health[k.replace('Error','RetryAt') as `${string}RetryAt`]<=Date.now()?'上次同步受限 · 可重试':String(v)}</span></div>)}<div className="store-actions"><button onClick={()=>storeAction('test',s)}>测试连接 <ArrowUpRight size={14}/></button><button onClick={()=>{setEditStore({...s,api_key:''});setModal('store');}}><Pencil size={14}/>编辑</button><button aria-label={'移除 '+s.name} onClick={()=>storeAction('delete',s)}><Trash2 size={15}/></button></div></article>)}</div></>}
      {!reporting&&<footer><span>K <span className="subtle">/</span> OZON工作台</span><button onClick={async()=>{if(!('Notification'in window)){setMessage('当前浏览器不支持系统通知');return;}const p=await Notification.requestPermission();setNotification(p==='granted');setMessage(p==='granted'?'已开启本页面的浏览器补货通知':'未获得浏览器通知权限');}}><Activity size={14}/>{notification?'页面补货通知已开启':'开启浏览器补货通知'}</button><span>显示时间：北京时间</span></footer>}
      </div>
    </IssueArea></main></div>
    {message&&<div className="toast" role="status"><Check size={17}/>{message}</div>}
    <DashboardDialog modal={modal} setModal={setModal} error={error} editStore={editStore} setEditStore={setEditStore} storeAction={storeAction}/>
    {detail&&<InventoryDetail detail={detail} closeDetail={closeDetail} onStop={()=>{setStopProduct(detail);setDetail(null)}} onArrange={()=>{if(detail.scope==='store'){changeScope('cluster');setOpsShop(detail.store);setStore(detail.storeId);setQuery(detail.offer);setStatus('all');selectView('clusters');setMessage('已展开该货号，请选择实际收货集群安排补货');}else{setPlanRow(detail);setDetail(null);}}}/>}
    {orderOpen&&<OrderSheet rows={sorted.filter(r=>picked.includes(r.id))} onClose={()=>setOrderOpen(false)}/>}
    {stopProduct&&<StopForm product={stopProduct} policy={data?.stopped?.find((p)=>p.storeId===stopProduct.storeId&&p.offer===stopProduct.offer)} onRefresh={async()=>{await load();}} onClose={()=>setStopProduct(null)}/>}
    {planRow&&<PlanForm row={planRow} onSaved={async()=>{await load();setMessage('补货计划已保存，建议数量已重新计算');}} onClose={()=>setPlanRow(null)}/>}
  </div>;
}
