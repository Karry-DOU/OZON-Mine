'use client';
import {LiveOzon} from './live-ozon';
import {LedgerSync} from './ledger-sync';
import {InventoryPanel} from './inventory-panel';
import {StrategyPage} from './strategy-page';
import {DashboardDialog,InventoryDetail,useStockDetail} from './dashboard-dialogs';
import {useInventoryFilters} from './use-inventory-filters';
import {fmt,humanTime,statuses,isAlert} from './inventory-display';
import {groups,localMerge,operations} from './operations-merge';
import {LogOut,UserRound,Settings as SettingsIcon,PanelLeftClose,PanelLeftOpen} from 'lucide-react';
import {IssueArea,IssueDot,IssueFold} from "./issue-fold";
import {SyncButton} from './sync-button';

import {everyHalfHour} from './sync-clock';

import {LiquidButton, ScopeLens} from './liquid-controls';
import {AppearanceSwitch} from './glass-layer';
import {clusterLabel} from '../lib/cluster-label';
import {useState,useEffect,useLayoutEffect,useRef,useMemo} from 'react';
import {Layers3,LayoutDashboard,TriangleAlert,Plug,RefreshCw,ArrowUpRight,Plus,X,Check,Clock3,PackageCheck,Truck,Activity,ShieldCheck,SlidersHorizontal,ChevronRight,Trash2,Pencil,Power,Tags} from 'lucide-react';
import {Settings} from '../lib/model';
import {PlansPanel,PlanForm} from './replenishment';

import {OrderSheet,StoppedPanel,StopForm} from './operations';

import {InactivityPanel} from './inactivity';
import {OrderMonitor} from './order-monitor';
import {ReceiptText} from 'lucide-react';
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
async function api(path:string,body?:any):Promise<any> {const r=await fetch('/api/'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});const data:any=await r.json();if(!r.ok)throw Object.assign(new Error(data.error||'请求失败'),{retryAt:data.retryAt});return data;}
import {DailySales} from './daily-sales';
import {NativeReport} from './native-report';
import {useWorkbench,ScopeControls,scopedData,routeId,empty,type Choice} from './workbench-scope';
const demoContext={csrf:'',items:[],ver:-1,bizCalendar:{}};
function MergeTabs({label,items,active,scope,onSelect}:{label:string;items:typeof groups[number]["items"];active:string;scope:ViewScope;onSelect:(id:string)=>void}) {
  const wrapRef=useRef<HTMLDivElement>(null);
  const [pill,setPill]=useState<{x:number;y:number;w:number;h:number}|null>(null);
  useLayoutEffect(()=>{
    const wrap=wrapRef.current;
    if(!wrap)return;
    const sync=()=>{
      const btn=wrap.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if(!btn){setPill(null);return;}
      const x=btn.offsetLeft,y=btn.offsetTop,w=btn.offsetWidth,h=btn.offsetHeight;
      setPill(p=>p&&p.x===x&&p.y===y&&p.w===w&&p.h===h?p:{x,y,w,h});
    };
    sync();
    if(typeof ResizeObserver==='undefined')return;
    const ro=new ResizeObserver(sync);
    ro.observe(wrap);
    wrap.querySelectorAll("button").forEach(button=>ro.observe(button));
    return ()=>ro.disconnect();
  },[active,items,scope]);
  return <div ref={wrapRef} className="merge-tabs" role="group" aria-label={label}>
    {pill&&<span className="merge-tab-pill" aria-hidden="true" style={{transform:`translate3d(${pill.x}px,${pill.y}px,0)`,width:pill.w,height:pill.h}}/>}
    {items.map(([id,title])=><button key={id} aria-pressed={active===id} onClick={()=>onSelect(id)}>{id==='clusters'&&scope==='store'?'店铺分析':title}</button>)}
  </div>;
}
export default function Dashboard({accessLogVisible,email,loginAdmin}:{accessLogVisible:boolean;email:string;loginAdmin:boolean}) {
  const [compactNav,setCompactNav]=useState(false);
  useEffect(()=>{try{setCompactNav(localStorage.getItem('kroom:compact-nav')==='1');}catch{}},[]);
  function toggleNav(){
    setCompactNav(!compactNav);
    try{localStorage.setItem('kroom:compact-nav',compactNav?'0':'1');}catch{}
  }
  const [data,setData]=useState<any>(null),[view,setView]=useState('overview'),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(''),[modal,setModal]=useState(''),[editStore,setEditStore]=useState<any>({});
  const categories=useSkuCategories();
  const [merged,setMerged]=useState(false);
  const [railHidden,hideRail]=useState(false);
  const [returnsTool,setReturnsTool]=useState(false);
  // Tool tabs share the monitor's store scope, sync target and visit permissions.
  const tab=view==='orderTools'?'finance':view==='adTools'?'advertising':view;
  const tool=view!==tab||(tab==='returns'&&returnsTool);
  const stageRef=useRef<HTMLDivElement>(null);
  const group=groups.find(g=>g.items.some(([id])=>id===view))??groups[0];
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
    const found=(data?.stores||[]).filter((s:any)=>s.name===next.shop&&s.enabled);
    setStore(next.shop?(found.length===1?found[0].id:'unmatched'):'all');
    setCluster('all');setPage(1);setPicked([]);
  }
  useEffect(()=>{if(merged&&loggedIn)void load()},[loggedIn]);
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
    setReturnsTool(false);
    setView(id);
    setError('');
    setMessage('');
    const entry=groups.find(g=>g.items.some(([key])=>key===id));
    if(entry)remember(old=>({...old,[entry.title]:id}));
    window.scrollTo(0,0);
  }
  const [navigationReady,setNavigationReady]=useState(false);
  useEffect(()=>{
    if(localMerge()){
      document.documentElement.dataset.theme='light';
      document.documentElement.dataset.material='solid';
      setMerged(true);
      const hash=window.location.hash.slice(1);
      selectView(routeId(hash));
    }else if(window.location.hash==='#accounts')setView('accounts');
    setNavigationReady(true);
  },[]);
  useEffect(()=>{
    if(navigationReady&&merged){
      window.history.replaceState(window.history.state,'','#'+view);
      return;
    }
    if(navigationReady)syncSettingsAddress(tab,window.location,window.history);
  },[view,tab,navigationReady,merged]);
  const [planRow,setPlanRow]=useState<any>(null);
  const syncing=useRef(false),dataRef=useRef<any>(null);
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
  async function load(){
    const sequence=++loadSequence.current;
    try{
      const snapshot=await api('dashboard');
      if(sequence!==loadSequence.current)return dataRef.current;
      dataRef.current=snapshot;setData(snapshot);setError('');
      return snapshot;
    }catch(e:any){
      if(sequence===loadSequence.current)setError(e.message);
      return null;
    }
  }
  const [syncProgress,setSyncProgress]=useState<number>(),[syncDone,setSyncDone]=useState(false);
  async function sync(id?:string,force=false,active=()=>true,changed?:string[]){
    if(syncing.current)return;syncing.current=true;setBusy(true);setSyncProgress(undefined);setSyncDone(false);
    const problems:typeof syncIssues=[];let pending=false,inventoryUpdated=false;
    try{
      const d=changed?dataRef.current:await load();if(!d)return;
      const stores=d.stores.filter((s:any)=>s.enabled&&(!id||s.id===id));
      const parts=Object.entries({inventory:'库存',recent:'近期销量',comparison:'同期销量',advice:'昨日建议'});
      const tasks:{s:{id:string;name:string};part:string;label:string}[]=stores.flatMap((s:any)=>parts
        .filter(([part])=>s.health?.[part+'RetryAt']>Date.now()?false:
          force&&!!s.health?.[part+'Error']||s.autoParts?.includes(part)&&(!changed||changed.includes(part)))
        .map(([part,label])=>({s,part,label})));
      const requested=tasks.length>0;
      for(const [index,{s,part,label}] of tasks.entries()){
          if(!active())return;
          setSyncProgress(tasks.length>1?index/tasks.length:undefined);
          setProgress(s.name+' · '+label);
          try{const result=await api('sync',{id:s.id,part,force});if(result.busy||result.cooldown)pending=true;if(part==='inventory'&&result.ok)inventoryUpdated=true;}
          catch(e:any){problems.push({storeId:s.id,part,text:s.name+' · '+label+'：'+e.message,until:Date.parse(e.retryAt??'')||undefined});}
      }
      if(requested){
        const refreshed=await load();
        setSyncDone(!!refreshed&&!pending&&!problems.length);
      }
      if(inventoryUpdated)void categories.refresh().catch(()=>{});
      if(requested)setSyncIssues(old=>[
        ...old.filter(i=>!tasks.some(({s,part})=>i.storeId===s.id&&i.part===part)),
        ...problems
      ]);
      const waits=stores.flatMap((s:any)=>parts.flatMap(([part,label])=>s.health?.[part+'RetryAt']>Date.now()?
        [s.name+' · '+label+' '+new Date(s.health[part+'RetryAt']).toLocaleString('zh-CN')+' 可重试']:[]));
      if(!problems.length&&force)setMessage(waits.length?'冷却中 · '+waits.join('，'):pending?'已有任务或接口冷却中':requested?'同步完成':'已复用最近成功数据');
    }finally{syncing.current=false;setBusy(false);setProgress('');}
  }
  useEffect(()=>{void load();},[business.ctx?.revision]);
  const autoIds='[]';
  useEffect(()=>{
    if(!navigationReady||!inventoryTab||tab==='stores')return;
    let cancelled=false;
    const active=()=>!cancelled&&!document.hidden;
    const stops=(JSON.parse(autoIds) as string[]).map((id,slot)=>store==='all'||store===id?
      everyHalfHour('workbench:'+id,()=>void sync(id,false,active),undefined,slot):()=>{});
    return ()=>{cancelled=true;stops.forEach(stop=>stop());};
  },[navigationReady,inventoryTab,tab,store,autoIds]);
  useEffect(()=>{if(!message)return;const t=setTimeout(()=>setMessage(''),5000);return()=>clearTimeout(t);},[message]);
  useEffect(()=>{if(!notification||!data)return;const currentRows=scope==='store'?data.aggregatedRows||[]:data.rows;
    for(const row of currentRows)if(row.plannedInbound>0)for(const risk of ['out','urgent','low'])notified.current.delete(row.id+'|'+risk);
    for(const r of currentRows.filter(isAlert)){const k=r.id+'|'+r.status;if(!notified.current.has(k)){notified.current.add(k);new Notification('Ozon 补货提醒',{body:`${r.store} · ${clusterLabel(r.cluster)} · 货号 ${r.offer}：${statuses[r.status][0]}，建议 ${fmt(r.quantity)} 件`});}}},[data,notification,scope]);
  async function saveSettings(draft:Settings){
    try{
      const previous=dataRef.current?.range;
      await api('settings',draft);
      const updated=await load();setMessage('补货策略已保存');
      const changed=['recent','comparison'].filter(p=>JSON.stringify(previous?.[p])!==JSON.stringify(updated?.range?.[p]));
      if(updated&&changed.length)void sync(undefined,false,()=>true,changed);
    }catch(e:any){setError(e.message);}
  }
  async function storeAction(action:string,s:any){
    try{
      if(action==='delete'&&!confirm(`移除 ${s.name} 的接口配置？`))return;
      const result=await api('stores',{...s,action});
      await load();
      if(action==='save'||action==='delete')void categories.refresh(true).catch(()=>{});
      if(action==='save')setModal('');
      setMessage(result.message||'店铺配置已更新');
    }catch(e:any){setError(e.message);}
  }
  if(!navigationReady)return <div role="status" aria-label="加载工作台" className="workbench-boot-skeleton"><div className="skel-rail"/><div className="skel-main"><div className="skel-bar"/><div className="skel-cards"><div className="skel-card"/><div className="skel-card"/><div className="skel-card"/><div className="skel-card"/></div></div></div>;
  return <div className={merged?"app-shell merge-shell":"app-shell"} data-rail-hidden={merged&&railHidden} data-compact-nav={compactNav&&!(merged&&narrowScreen)}>{merged&&!railHidden&&<button className="rail-scrim" aria-label="关闭导航" onClick={()=>hideRail(true)}/>}<PageVisit module={navigationReady?tab:null}/>
    <aside className="sidebar" id="workbench-nav" inert={merged&&railHidden}>{merged&&<div className="console-id"><span className="brand-icon" role="img" aria-label="OZON"/>
      <strong>K</strong><span className="console-name">工作台</span>{narrowScreen&&<button className="drawer-close" aria-label="关闭侧栏" onClick={()=>hideRail(true)}><X size={19}/></button>}</div>}<div className="brand"><span className="brand-icon" role="img" aria-label="OZON"/><div>K<span>工作台</span></div>
      </div><div className="workspace"><span className="workspace-logo">O</span><div>私有账本<small>{data?.stores.length??0} 家店铺 · 离线</small></div></div><div className="nav-label">工作台</div><nav aria-label="工作台">{merged?[
        ['经营分析','销售','广告','退货'],
        ['商品与库存','商品','库存','补货','价格'],
        ['业务管理','数据','汇率','店铺']
      ].map(([label,...titles])=><section key={label} className="rail-section" aria-label={label}>
        <h2>{label}</h2>{titles.map(name=>groups.find(item=>item.title===name)!).map(({title,icon:Symbol,items})=>
      <button key={title} aria-label={title} title={title} aria-current={group.title===title?'page':undefined}
        className={group.title===title?'active':''} onClick={()=>selectView(lastTabs[title]||items[0][0])}>
        <Symbol size={19}/><span className="nav-title">{title}</span>
        {title==='补货'&&rows.some(isAlert)&&<span className="nav-count">{rows.filter(isAlert).length}</span>}
      </button>)}{label==='业务管理'&&<button className="rail-settings" title="设置" aria-label="设置" aria-current={group.title==='设置'?'page':undefined} onClick={()=>selectView(lastTabs['设置']||'accounts')}><SettingsIcon size={17}/><span className="nav-title">设置</span></button>}</section>):[['overview',LayoutDashboard,'库存总览'],['alerts',TriangleAlert,'补货提醒'],['clusters',Layers3,scope==='store'?'店铺分析':'集群分析'],['inactivity',Clock3,'滞销预警'],['advertising',Activity,'广告监控'],['prices',SlidersHorizontal,'价格监控'],['sku-categories',Tags,'货号管理'],['finance',ReceiptText,'订单监控'],['returns',PackageCheck,'退货情况'],['plans',Truck,'补货计划'],['stopped',Power,'停售货号'],['stores',Plug,'店铺与接口'],['accounts',ShieldCheck,'网站设置']].map(([id,Icon,title]:any)=><button key={id} title={title} aria-label={title} aria-current={tab===id?'page':undefined} onClick={()=>setView(id)} className={tab===id?'active':''}><Icon size={18}/><span className="nav-title">{title}</span>{id==='alerts'&&<span className="nav-count">{rows.filter(isAlert).length}</span>}</button>)}</nav>{merged&&<div className="rail-foot">
      <LedgerSync reload={business.reload} generatedAt={business.ctx?.synced}/>
      <div className="rail-identity">
        <button className="account-link" title={accountEmail||'本地账号 · 网站权限'} aria-label={'账号信息 '+(accountEmail||'本地账号')} onClick={()=>selectView('accounts')}>
          <span className="rail-avatar">{accountEmail?accountEmail.slice(0,1).toUpperCase():<UserRound size={16}/>}</span>
          <span className="identity-copy"><b>{accountEmail.split('@')[0]||'本地账号'}</b></span>
        </button>
        
      </div>
    </div>}<div className="sidebar-bottom">{!merged&&<AppearanceSwitch/>}<div className="safe-note"><ShieldCheck size={17}/><div>已登录工作空间<small>密钥保留在服务端</small></div></div></div></aside>
    {(!merged||!narrowScreen)&&<button type="button" className="rail-toggle" onClick={toggleNav} aria-label={compactNav?'展开侧栏':'收起侧栏'}
      title={compactNav?'展开侧栏':'收起侧栏'} aria-expanded={!compactNav} aria-controls="workbench-nav"><ChevronRight size={17} strokeWidth={2.3} aria-hidden/></button>}
    <div className="main">
      <main className="content" data-view={tab}><IssueArea><div className="page-heading" data-module={tab}>{merged&&<button type="button" className="merge-rail" aria-label={railHidden?'打开侧栏':'隐藏侧栏'} aria-controls="workbench-nav" aria-expanded={!railHidden} onClick={()=>{if(railHidden&&compactNav&&!narrowScreen)toggleNav();hideRail(!railHidden)}}>{railHidden?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}</button>}
      <div className="page-title"><h1>{merged?({'销售':'销售数据','广告':'广告数据','库存':'库存数据','商品':'商品管理','汇率':'汇率管理','数据':'数据中心','店铺':'店铺管理','价格':'价格监控','补货':'补货管理'} as Record<string,string>)[group.title]||group.title:({overview:'库存总览',alerts:'补货提醒',clusters:scope==='store'?'店铺分析':'集群分析',plans:'补货计划',advertising:'广告监控',prices:'价格监控','sku-categories':'货号管理',finance:'订单监控',returns:'退货情况',inactivity:'滞销预警',stopped:'停售货号',stores:'店铺与接口',accounts:'网站设置',strategy:'网站设置'} as any)[tab]}</h1><IssueDot/></div>
      {merged&&group.items.length>1&&<MergeTabs key={group.title} label={group.title} items={group.items} active={view} scope={scope} onSelect={selectView}/>}
      {merged&&loggedIn&&tab==='returns'&&<button type="button" className="tool-link" aria-expanded={returnsTool} onClick={()=>setReturnsTool(open=>!open)}>{returnsTool?'返回周期数据':'退货工具'}</button>}
      {tab==='accounts'&&<div className="heading-sub-actions" aria-label="账号与访问入口">
        {loginAdmin&&<a href="/auth/accounts" className="heading-sub-btn">登录账号管理</a>}
        {accessLogVisible&&<a href="/settings/access-log" className="heading-sub-btn"><Clock3 size={14} aria-hidden="true"/>访问记录</a>}
        <form method="post" action="/auth/logout"><button className="heading-sub-btn heading-sub-logout" type="submit">退出登录</button></form>
      </div>}
      {loggedIn&&!adminPage&&!preview&&<ScopeControls model={business} change={changeScopeFilters}/>}
      
      {!merged&&inventoryTab&&<div className="heading-actions">{!combinedStock&&<SyncButton className="button primary" disabled={merged} running={busy} success={syncDone} progress={syncProgress} busyLabel="同步中" onClick={()=>sync(store==='all'?undefined:store,true)}><RefreshCw size={16}/>{merged?'离线快照':'立即同步'}</SyncButton>}</div>}
</div>
      <div ref={stageRef} className="view-stage">
      {loggedIn&&merged&&<LiveOzon stores={data?.stores} tab={tab} refresh={()=>{business.reload();void load()}}/>}
      {loggedIn&&merged&&tab==='sales'&&<DailySales shop={opsShop} matches={business.matches} onRefresh={load}/>}
      {combinedStock&&<div className="stock-section"><h2>快照与货值</h2>
        <button className="button" onClick={()=>document.getElementById('cluster-stock')?.scrollIntoView({block:'start'})}>集群库存 ↓</button></div>}
      {merged&&reporting&&(!tool||!loggedIn)&&(
       preview||loggedIn
        ? tab!=='skuReport'&&<NativeReport key={adminPage||preview?tab+'-'+business.ctx?.revision:'analytics'} ctx={business.ctx||demoContext}
            choice={adminPage||preview?empty:business.choice} tab={preview?'sample':tab}
            reload={business.reload} go={selectView} registry={()=>{void load();void categories.refresh(true).catch(()=>{})}}/>
        : (business.status==='error'?<button className="button" onClick={business.reload}>重新连接运营后台</button>:
          business.status==='loading'?<div role="status">正在加载…</div>:<a href="/auth/login">重新登录</a>)
      )}
      {tab==='inactivity'&&<section className="scope-bar work-filter-surface"><ScopeLens scope={scope} onChange={changeScope}/></section>}
      {merged&&inventoryTab&&<div id="cluster-stock" className="merge-stamps">
        {combinedStock&&<h2>集群库存</h2>}
        <span>集群快照 · {selectedStores.filter((s:any)=>s.at).map((s:any)=>s.at.slice(0,10)).sort().at(-1)||'暂无数据'} · {selectedStores.filter((s:any)=>s.at).length}/{selectedStores.length} 家店铺</span>
        {!combinedStock&&<button onClick={()=>selectView('overview')}>查看库存总览 →</button>}
      </div>}
      {error&&<IssueFold label="异常"><div className="notice error" role="alert"><span>{error==='UNAUTHORIZED'?'请先登录后再访问。':error}</span><button onClick={()=>setError('')} aria-label="关闭错误"><X size={15}/></button></div></IssueFold>}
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
        ? <StrategyPage settings={settings} rows={data.rows||[]} loggedIn={loggedIn} reload={load} save={saveSettings}/>
        : !error&&<p role="status">正在读取补货策略…</p>)}
      {tab==='accounts'&&<AccountPermissionsPanel/>}
      {(!merged||loggedIn&&tool)&&tab==='advertising'&&<AdvertisingPanel matches={business.matches} onManage={()=>selectView('opsStores')} inventoryVersion={data?.generatedAt}/>}
      {tab==='inactivity'&&<InactivityPanel scope={scope} data={viewData} onRefresh={load} onDetail={openDetail}/>}
      {tab==='stopped'&&<StoppedPanel data={viewData} onRefresh={async()=>{await load();}}/>}
      {tab==='plans'&&<PlansPanel data={viewData} onDetail={openDetail} onRefresh={async()=>{await load();}}/>}
      {tab==='stores'&&<><div className="section-title"><div><h2>已配置的店铺 <span className="count">{data?.stores.length||0}</span></h2></div><LiquidButton className="button primary" onClick={()=>{setEditStore({name:'',client_id:'',api_key:'',enabled:true});setModal('store');}}><Plus size={16}/>添加店铺</LiquidButton></div><div className="store-grid">{data?.stores.map((s:any,i:number)=><article className="panel store-card" key={s.id}><div className="store-card-top"><span className={'store-avatar color-'+i%5}>{s.name.slice(0,1)}</span><div><h3>{s.name}</h3><small>Client ID · {s.client_id}</small></div><span className={'badge '+(!s.enabled?'gray':s.at&&!s.stale&&!s.health.inventoryError?'blue':'amber')}><i/>{!s.enabled?'已停用':s.at&&!s.stale&&!s.health.inventoryError?'已连接':'待验证'}</span></div><div className="connection-line"><span>Seller API Key</span><b>{s.keyConfigured?'•••• •••• •••• 已配置':'尚未配置'}</b></div><div className="connection-line"><span>库存最近成功同步</span><b>{humanTime(s.at)}</b></div><div className="connection-line"><span>销量 / 同期覆盖</span><b>{s.salesAt?'已获取':'待获取'} / {s.comparisonAt?'已获取':'待获取'}</b></div>{Object.entries(s.health).filter(([k])=>k.endsWith('Error')).map(([k,v]:any)=><div className="store-error" key={k}><TriangleAlert size={14}/><span>{s.health[k.replace('Error','RetryAt')]<=Date.now()?'上次同步受限 · 可重试':v}</span></div>)}<div className="store-actions"><button onClick={()=>storeAction('test',s)}>测试连接 <ArrowUpRight size={14}/></button><button onClick={()=>{setEditStore({...s,api_key:''});setModal('store');}}><Pencil size={14}/>编辑</button><button aria-label={'移除 '+s.name} onClick={()=>storeAction('delete',s)}><Trash2 size={15}/></button></div></article>)}</div></>}
      {!reporting&&<footer><span>K <span className="subtle">/</span> OZON工作台</span><button onClick={async()=>{if(!('Notification'in window)){setMessage('当前浏览器不支持系统通知');return;}const p=await Notification.requestPermission();setNotification(p==='granted');setMessage(p==='granted'?'已开启本页面的浏览器补货通知':'未获得浏览器通知权限');}}><Activity size={14}/>{notification?'页面补货通知已开启':'开启浏览器补货通知'}</button><span>显示时间：北京时间</span></footer>}
      </div>
    </IssueArea></main></div>
    {message&&<div className="toast" role="status"><Check size={17}/>{message}</div>}
    <DashboardDialog modal={modal} setModal={setModal} error={error} editStore={editStore} setEditStore={setEditStore} storeAction={storeAction}/>
    <InventoryDetail detail={detail} closeDetail={closeDetail} onStop={()=>{setStopProduct(detail);setDetail(null)}} onArrange={()=>{if(detail.scope==='store'){changeScope('cluster');setOpsShop(detail.store);setStore(detail.storeId);setQuery(detail.offer);setStatus('all');setView('overview');setMessage('已展开该货号，请选择实际收货集群安排补货');}else{setPlanRow(detail);setDetail(null);}}}/>
    {orderOpen&&<OrderSheet rows={sorted.filter(r=>picked.includes(r.id))} onClose={()=>setOrderOpen(false)}/>}
    {stopProduct&&<StopForm product={stopProduct} policy={data?.stopped?.find((p:any)=>p.storeId===stopProduct.storeId&&p.offer===stopProduct.offer)} onRefresh={async()=>{await load();}} onClose={()=>setStopProduct(null)}/>}
    {planRow&&<PlanForm row={planRow} onSaved={async()=>{await load();setMessage('补货计划已保存，建议数量已重新计算');}} onClose={()=>setPlanRow(null)}/>}
  </div>;
}
