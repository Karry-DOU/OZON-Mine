'use client';

import {useLayoutEffect,useRef,useState} from 'react';
import {Clock3,PanelLeftClose,PanelLeftOpen,RefreshCw} from 'lucide-react';
import {IssueDot} from './issue-fold';
import {SyncButton} from './sync-button';
import {ScopeControls,type Choice,type useWorkbench} from './workbench-scope';
import type {groups} from './operations-merge';
import type {ViewScope} from '../lib/scope';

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

type HeaderProps = {
  merged:boolean; railHidden:boolean; tab:string; view:string; group:typeof groups[number];
  scope:ViewScope; accessLogVisible:boolean; loginAdmin:boolean; business:ReturnType<typeof useWorkbench>;
  showScope:boolean; showSync:boolean; busy:boolean; syncDone:boolean; syncProgress?:number;
  selectView:(id:string)=>void; changeScopeFilters:(next:Choice)=>void; onToggleRail:()=>void; onSync:()=>void;
};

export function DashboardHeader({
  merged,railHidden,tab,view,group,scope,accessLogVisible,loginAdmin,business,
  showScope,showSync,busy,syncDone,syncProgress,selectView,changeScopeFilters,onToggleRail,onSync,
}:HeaderProps){
  return <div className="page-heading" data-module={tab}>{merged&&<button type="button" className="merge-rail" aria-label={railHidden?'打开侧栏':'隐藏侧栏'} aria-controls="workbench-nav" aria-expanded={!railHidden} onClick={onToggleRail}>{railHidden?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}</button>}
      <div className="page-title"><h1>{merged?({'销售':'销售数据','广告':'广告数据','库存':'库存数据','商品':'商品管理','汇率':'汇率管理','数据':'数据中心','店铺':'店铺管理','价格':'价格监控','补货':'补货管理'} as Record<string,string>)[group.title]||group.title:({overview:'库存总览',alerts:'补货提醒',clusters:scope==='store'?'店铺分析':'集群分析',plans:'补货计划',advertising:'广告监控',prices:'价格监控','sku-categories':'货号管理',finance:'订单监控',returns:'退货情况',inactivity:'滞销预警',stopped:'停售货号',stores:'店铺与接口',accounts:'网站设置',strategy:'网站设置'} as Record<string,string>)[tab]}</h1><IssueDot/></div>
      {merged&&group.items.length>1&&<MergeTabs key={group.title} label={group.title} items={group.items} active={view} scope={scope} onSelect={selectView}/>}
      {tab==='accounts'&&<div className="heading-sub-actions" aria-label="账号与访问入口">
        {loginAdmin&&<a href="/auth/accounts" className="heading-sub-btn">登录账号管理</a>}
        {accessLogVisible&&<a href="/settings/access-log" className="heading-sub-btn"><Clock3 size={14} aria-hidden="true"/>访问记录</a>}
        <form method="post" action="/auth/logout"><button className="heading-sub-btn heading-sub-logout" type="submit">退出登录</button></form>
      </div>}
      {showScope&&<ScopeControls model={business} change={changeScopeFilters}/>}

      {showSync&&<div className="heading-actions"><SyncButton className="button primary" disabled={merged} running={busy} success={syncDone} progress={syncProgress} busyLabel="同步中" onClick={onSync}><RefreshCw size={16}/>{merged?'离线快照':'立即同步'}</SyncButton></div>}
  </div>;
}
