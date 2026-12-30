'use client';

import {useId, useRef, useState, type KeyboardEvent} from 'react';
import {ChevronDown, Clock3, Layers, Settings2, X} from 'lucide-react';
import {SyncButton} from './sync-button';
import {useClock} from './use-clock';
import './ad-store-deck.css';

type Shop = Awaited<ReturnType<typeof import('../lib/ads-server').adsData>>['connections'][number];
type Props = {
  shops: Shop[];
  auto: boolean;
  onAuto: (enabled: boolean) => void;
  busy: boolean;
  saving: boolean;
  job: {shop?: string; part?: number; done?: boolean};
  onSync: (id: string, retryFailed: boolean) => void;
  onManage: () => void;
};

function status(shop: Shop, syncing: boolean) {
  if (syncing) return ['working', '同步中'];
  if (shop.rateLimited) return ['warning', '已限流，稍后重试'];
  if (shop.error) return ['warning', '同步失败'];
  if (shop.issues.length || shop.partialErrors.length) return ['warning', '部分报表待核实'];
  if (shop.status === 'running') return ['working', '正在生成'];
  return shop.configured ? ['ready', '已配置广告接口'] : ['idle', '未配置'];
}

function time(at: string | number, compact = false) {
  return new Date(at).toLocaleString('zh-CN', {
    timeZone:'Asia/Shanghai', hourCycle:'h23', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', ...(!compact && {year:'numeric',second:'2-digit'}),
  });
}

function ShopDetails({shop, busy, saving, job, onSync, onManage, close}: Pick<Props,
  'busy' | 'saving' | 'job' | 'onSync' | 'onManage'> & {shop: Shop; close: () => void}) {
  const now = useClock(!!shop.retryAt, 10000);
  const running = busy && job.shop === shop.id;
  const retry = shop.issues.length > 0;
  const [tone, label] = status(shop, running);
  return <div className="ad-shop-sheet">
    <div className="ad-shop-summary">
      <strong>{shop.name}</strong>
      <span className="ad-shop-state" data-tone={tone}>{label}</span>
      <span className="ad-shop-last"><Clock3 size={14}/>最近成功同步　{shop.lastSuccessAt ? time(shop.lastSuccessAt) : '暂无记录'}</span>
    </div>
    <div className="ad-shop-actions">
      {shop.configured && <SyncButton className="button primary small" running={running} progress={job.part}
        success={!!job.done && job.shop === shop.id} busyLabel="同步中" disabled={busy || saving}
        onClick={()=>onSync(shop.id, retry)}>{retry ? '重试失败报表' : '同步此店铺'}</SyncButton>}
      <button type="button" className="button small" onClick={onManage}><Settings2 size={15}/>管理 API</button>
      <button type="button" className="ad-shop-close" aria-label="收起店铺详情" onClick={close}><X size={17}/></button>
    </div>
    <div className="ad-shop-notes">
      {shop.status === 'running' && <p>商品报告 {shop.completed}/{shop.total}</p>}
      {shop.fallback && <p>显示上次成功报表</p>}
      {shop.retryAt && shop.retryAt > now && <p>可重试时间　{time(shop.retryAt)}</p>}
      {shop.error && <details className="ads-diagnostic"><summary>同步详情</summary><p>{shop.error}</p></details>}
      {shop.partialErrors.length > 0 && <p className="form-error">部分报表未完成：{shop.partialErrors.join('；')}</p>}
      {retry && <details className="ads-diagnostic"><summary>查看诊断信息</summary>
        {shop.issues.map((issue,i)=><p key={i}>{issue.code} · {new Date(issue.at).toLocaleString('zh-CN')}<br/>{issue.diagnostic}</p>)}
      </details>}
    </div>
  </div>;
}

export function AdStoreDeck({shops, auto, onAuto, ...actions}: Props) {
  const panelId = useId();
  const rail = useRef<HTMLDivElement>(null);
  // Keep the previous details mounted while their closing transition finishes.
  const [selection, select] = useState({id:shops.length === 1 ? shops[0].id : '', open:shops.length === 1});
  const current = shops.find(s=>s.id === selection.id);
  const open = !!current && selection.open;
  function close() {
    select({...selection, open:false});
    rail.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus({preventScroll:true});
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = {ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:shops.length-1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const cards = rail.current?.querySelectorAll('button');
    cards?.[(next + shops.length) % shops.length].focus();
  }
  return <section className="ad-shop-deck" aria-label="店铺连接"
    onKeyDown={e=>{if (open && e.key === 'Escape') {e.stopPropagation(); close();}}}>
    <div className="ad-shop-heading">
      <div><Layers size={18}/><strong>店铺连接</strong><span>{shops.length} 家</span></div>
      <label>自动更新 <span>每 2 小时</span>
        <input type="checkbox" role="switch" checked={auto} onChange={e=>onAuto(e.target.checked)}/>
      </label>
    </div>
    {shops.length === 0 ? <p className="muted-text">暂无启用的店铺</p> :
      <div className="ad-shop-rail" ref={rail} role="group" aria-label="选择店铺查看详情">
        {shops.map((shop,index)=>{
          const active = open && current.id === shop.id;
          const [tone, label] = status(shop, actions.busy && actions.job.shop === shop.id);
          const initials = shop.name.trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase();
          return <button type="button" key={shop.id} className="ad-shop-tab" aria-expanded={active}
            aria-controls={panelId} aria-label={shop.name+'，'+label} onKeyDown={e=>navigate(e,index)}
            onClick={event=>{
              const row = rail.current;
              const card = event.currentTarget;
              if (!active && row && row.scrollWidth > row.clientWidth) {
                row.scrollTo({left:card.offsetLeft - (row.clientWidth - card.offsetWidth)/2});
              }
              select({id:shop.id, open:!active});
            }}>
            <span className="ad-shop-face">
              <span className="ad-shop-title">
                <span className="ad-shop-mark" aria-hidden="true">{initials}</span>
                <strong>{shop.name}</strong><ChevronDown size={15}/>
              </span>
              <span className="ad-shop-state" data-tone={tone}>{label}</span>
              <span className="ad-shop-peek">{shop.lastSuccessAt ? '上次同步 '+time(shop.lastSuccessAt,true) : '暂无同步记录'}</span>
            </span>
          </button>;
        })}
      </div>}
    <div id={panelId} className="ad-shop-reveal" data-open={open} inert={!open} role="region"
      aria-label={current ? current.name+' · 店铺详情' : '店铺详情'}>
      <div>{current && <ShopDetails key={current.id} shop={current} {...actions} close={close}/>}</div>
    </div>
  </section>;
}
