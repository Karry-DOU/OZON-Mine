'use client';

import {Activity, ChevronRight, Clock3, Layers3, LayoutDashboard, PackageCheck, Plug, Power,
  ReceiptText, Settings as SettingsIcon, ShieldCheck, SlidersHorizontal, Tags, TriangleAlert,
  Truck, UserRound, X, type LucideIcon} from 'lucide-react';
import {LedgerSync} from './ledger-sync';
import {AppearanceSwitch} from './glass-layer';
import {groups} from './operations-merge';
import type {ViewScope} from '../lib/scope';

type SidebarProps = {
  merged:boolean; railHidden:boolean; compactNav:boolean; narrowScreen:boolean;
  group:typeof groups[number]; lastTabs:Record<string,string>; tab:string; scope:ViewScope;
  accountEmail:string; storeCount:number; alertCount:number; generatedAt?:string;
  hideRail:(hidden:boolean)=>void; toggleNav:()=>void; reload:()=>void;
  selectView:(id:string)=>void; setView:(id:string)=>void;
};

export function DashboardSidebar({
  merged,railHidden,compactNav,narrowScreen,group,lastTabs,tab,scope,accountEmail,
  storeCount,alertCount,generatedAt,hideRail,toggleNav,reload,selectView,setView,
}:SidebarProps){
  return <>
    <aside className="sidebar" id="workbench-nav" inert={merged&&railHidden}>{merged&&<div className="console-id"><span className="brand-icon" role="img" aria-label="OZON"/>
      <strong>K</strong><span className="console-name">工作台</span>{narrowScreen&&<button className="drawer-close" aria-label="关闭侧栏" onClick={()=>hideRail(true)}><X size={19}/></button>}</div>}<div className="brand"><span className="brand-icon" role="img" aria-label="OZON"/><div>K<span>工作台</span></div>
      </div><div className="workspace"><span className="workspace-logo">O</span><div>私有账本<small>{storeCount} 家店铺 · 离线</small></div></div><div className="nav-label">工作台</div><nav aria-label="工作台">{merged?[
        ['经营分析','销售','广告','退货'],
        ['商品与库存','商品','库存','补货','价格'],
        ['业务管理','数据','汇率','店铺']
      ].map(([label,...titles])=><section key={label} className="rail-section" aria-label={label}>
        <h2>{label}</h2>{titles.map(name=>groups.find(item=>item.title===name)!).map(({title,icon:Symbol,items})=>
      <button key={title} aria-label={title} title={title} aria-current={group.title===title?'page':undefined}
        className={group.title===title?'active':''} onClick={()=>selectView(lastTabs[title]||items[0][0])}>
        <Symbol size={19}/><span className="nav-title">{title}</span>
        {title==='补货'&&alertCount>0&&<span className="nav-count">{alertCount}</span>}
      </button>)}{label==='业务管理'&&<button className="rail-settings" title="设置" aria-label="设置" aria-current={group.title==='设置'?'page':undefined} onClick={()=>selectView(lastTabs['设置']||'accounts')}><SettingsIcon size={17}/><span className="nav-title">设置</span></button>}</section>):([['overview',LayoutDashboard,'库存总览'],['alerts',TriangleAlert,'补货提醒'],['clusters',Layers3,scope==='store'?'店铺分析':'集群分析'],['inactivity',Clock3,'滞销预警'],['advertising',Activity,'广告监控'],['prices',SlidersHorizontal,'价格监控'],['sku-categories',Tags,'货号管理'],['finance',ReceiptText,'订单监控'],['returns',PackageCheck,'退货情况'],['plans',Truck,'补货计划'],['stopped',Power,'停售货号'],['stores',Plug,'店铺与接口'],['accounts',ShieldCheck,'网站设置']] satisfies [string,LucideIcon,string][]).map(([id,Icon,title])=><button key={id} title={title} aria-label={title} aria-current={tab===id?'page':undefined} onClick={()=>setView(id)} className={tab===id?'active':''}><Icon size={18}/><span className="nav-title">{title}</span>{id==='alerts'&&<span className="nav-count">{alertCount}</span>}</button>)}</nav>{merged&&<div className="rail-foot">
      <LedgerSync reload={reload} generatedAt={generatedAt}/>
      <div className="rail-identity">
        <button className="account-link" title={accountEmail||'本地账号 · 网站权限'} aria-label={'账号信息 '+(accountEmail||'本地账号')} onClick={()=>selectView('accounts')}>
          <span className="rail-avatar">{accountEmail?accountEmail.slice(0,1).toUpperCase():<UserRound size={16}/>}</span>
          <span className="identity-copy"><b>{accountEmail.split('@')[0]||'本地账号'}</b></span>
        </button>

      </div>
    </div>}<div className="sidebar-bottom">{!merged&&<AppearanceSwitch/>}<div className="safe-note"><ShieldCheck size={17}/><div>已登录工作空间<small>密钥保留在服务端</small></div></div></div></aside>
    {(!merged||!narrowScreen)&&<button type="button" className="rail-toggle" onClick={toggleNav} aria-label={compactNav?'展开侧栏':'收起侧栏'}
      title={compactNav?'展开侧栏':'收起侧栏'} aria-expanded={!compactNav} aria-controls="workbench-nav"><ChevronRight size={17} strokeWidth={2.3} aria-hidden/></button>}
  </>;
}
