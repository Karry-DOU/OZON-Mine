'use client';
import {useClock} from './use-clock';
import {CalendarClock,ChevronDown,ChevronRight,History} from 'lucide-react';
import {Menu} from '@base-ui/react/menu';
import {FilterSelect} from './filter-select';
import {PRICE_HOUR,PRICE_CLOCK_GRACE,beijingDateTime,scheduledTime,type PriceClockRow} from '../lib/price-clock';
import {inRange,validRange} from '../lib/daily-price';
import {SyncButton} from './sync-button';
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {LiquidButton} from './liquid-controls';
import {FeeDialog} from './price-fees';
import {PromoPrice} from './promo-price';
import {priceCounts,selectionsMatchPreview,PRICE_SELECTION_LIMIT,type PricePick,type PricePlan,type PriceState,type PriceUpdateItem} from '../lib/price-update';
import {roundSalePrice,SALE_PRICE_ROUNDING} from '../lib/price-rounding';
const amount=(n:number|null)=>n===null?'—':n.toLocaleString('zh-CN',{maximumFractionDigits:2});
type UpdateResponse={canWrite?:boolean;isOwner?:boolean;allowedStoreIds?:string[];plan?:PricePlan;recent?:PricePlan[];error?:string;code?:string};
const labels={ready:'待确认',sending:'提交中',success:'已同步',failed:'失败',skipped:'跳过',pending:'待核实',expired:'未确认 · 可重新预览'};
type ChangedProduct=Pick<PricePick,'storeId'|'offer'>;
export function BulkPriceActions({picks,onRefresh,onLock,onClear}:{picks:PricePick[];onRefresh:(items:ChangedProduct[])=>void;onLock:(value:boolean)=>void;onClear:()=>void}){
  const [permission,setPermission]=useState<boolean|null>(null),[plan,setPlan]=useState<PricePlan|null>(null);
  const [recent,setRecent]=useState<PricePlan[]>([]);
  const [allowedStores,setAllowedStores]=useState<string[]>([]),[isOwner,setIsOwner]=useState(false);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[stale,setStale]=useState(false);
  const sending=useRef(false);
  const [day,setDay]=useState(''),[hour,setHour]=useState('');
  const at=scheduledTime(day,hour);
  const [limits,setLimits]=useState<Record<string,{min:string;max:string}>>({});
  const [common,setCommon]=useState({min:'',max:''});
  const range=(key:string)=>({min:Number(limits[key]?.min),max:Number(limits[key]?.max)});
  const daily=!!plan?.dailyPreview&&plan.status==='preview';
  const dailyView=daily||!!plan?.daily||!!plan?.dailyParent;
  const selected=plan?.items.filter(i=>i.state==='ready')??[];
  const boundsNeeded=daily?selected.filter(i=>!validRange(range(i.key))).length:0;
  const oneCurrency=new Set(selected.map(i=>i.currency)).size===1;
  const limitBox=(key:string,label:string,field:'min'|'max')=>{
    const pair=(key?limits[key]:common)??{min:'',max:''};
    const name=field==='min'?'最低价':'最高价';
    return <input className="pc-money" type="text" inputMode="numeric" autoComplete="off" placeholder={name} disabled={busy} aria-label={label+' '+name} value={pair[field]} onChange={e=>{
      if(!/^\d{0,11}$/.test(e.target.value))return;
      const next={...pair,[field]:e.target.value};
      if(key)setLimits(old=>({...old,[key]:next}));else setCommon(next);
    }}/>;
  };
  const [listOpen,showList]=useState(false),[records,setRecords]=useState<PriceClockRow[]>([]),[last,setLast]=useState<number>();
  async function listClock(){
    if(sending.current)return;
    sending.current=true;setBusy(true);setError('');
    try{
      const response=await fetch('/api/price-updates?clock=1',{cache:'no-store'});
      const data=await response.json() as {records:PriceClockRow[];last?:{at:number};error?:string};
      if(!response.ok)throw Error(data.error||'读取失败');
      setRecords(data.records);setLast(data.last?.at);showList(true);
    }catch(e){setError((e as Error).message);}finally{sending.current=false;setBusy(false);}
  }
  async function inspectClock(id:string){
    if(sending.current)return;
    sending.current=true;setBusy(true);setError('');
    try{
      const response=await fetch('/api/price-updates?id='+encodeURIComponent(id),{cache:'no-store'});
      const data=await response.json() as UpdateResponse;
      if(!response.ok||!data.plan)throw Error(data.error||'无法读取计划');
      setPlan(data.plan);setStale(false);showList(false);setOpen(true);
    }catch(e){setError((e as Error).message);}finally{sending.current=false;setBusy(false);}
  }
  useEffect(()=>{
    let active=true;
    fetch('/api/price-updates',{cache:'no-store'}).then(r=>r.json() as Promise<UpdateResponse>).then(v=>{
      if(active){setPermission(v.canWrite===true);setAllowedStores(v.allowedStoreIds||[]);setIsOwner(v.isOwner===true);if(v.plan)setPlan(v.plan);if(v.recent)setRecent(v.recent);}
    }).catch(()=>{if(active)setPermission(false);});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    let active=true,timer:ReturnType<typeof setTimeout>|undefined;
    const refresh=(event:Event)=>{
      const storeId=(event as CustomEvent<{id:string}>).detail?.id;
      if(sending.current||!recent.some(p=>p.items.some(r=>r.storeId===storeId&&['pending','expired','sending'].includes(r.state))))return;
      clearTimeout(timer);
      timer=setTimeout(()=>{
        fetch('/api/price-updates',{cache:'no-store'}).then(r=>r.json() as Promise<UpdateResponse>).then(v=>{
          if(!active)return;
          if(v.recent)setRecent(v.recent);
          setPlan(old=>old&&old.status!=='preview'?(v.recent?.find(p=>p.id===old.id)||old):old);
        }).catch(()=>{});
      },250);
    };
    window.addEventListener('kroom:price-reconciled',refresh);
    return ()=>{active=false;clearTimeout(timer);window.removeEventListener('kroom:price-reconciled',refresh);};
  },[recent]);
  const [permissionLoading,setPermissionLoading]=useState(false),[refreshing,setRefreshing]=useState(false);
  async function refreshPermission(){
    setPermissionLoading(true);
    try{const response=await fetch('/api/price-updates',{cache:'no-store'}),v=await response.json() as UpdateResponse;
      if(!response.ok)throw new Error(v.error||'读取改价权限失败');
      setPermission(v.canWrite===true);setAllowedStores(v.allowedStoreIds||[]);setIsOwner(v.isOwner===true);setError('');
    }catch(e){setError((e as Error).message);}finally{setPermissionLoading(false);}
  }
  async function request(action:string,id?:string,timed=false,repeat=false){
    const response=await fetch('/api/price-updates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      action,id,...(action==='preview'?{items:picks,timed,daily:repeat}:{}),...(action==='schedule'?{at,daily,...(daily?{ranges:selected.map(i=>({key:i.key,...range(i.key)}))}:{})}:{}),...(['confirm','schedule','cancelSchedule'].includes(action)?{confirmed:true}:{})
    })});
    const result=await response.json() as UpdateResponse;
    if(!response.ok){if(response.status===403)setPermission(false);if(result.code==='PRICE_CHANGED'){setStale(true);onRefresh(action==='preview'?picks:plan?.items??[]);}throw new Error(result.error||'改价请求失败');}
    return result.plan as PricePlan;
  }
  async function run(action:string,timed=false,repeat=timed){
    if(sending.current)return;
    sending.current=true;setBusy(true);setRefreshing(action==='refresh');setError('');onLock(true);
    if(action==='preview'||action==='retry')setStale(false);
    try{
      const next=await request(action,plan?.id,timed,repeat);
      if(action==='preview'&&timed){
        const first=beijingDateTime((Math.floor(Date.now()/PRICE_HOUR)+1)*PRICE_HOUR);
        if(!open||!day||!hour){setDay(first.slice(0,10));setHour(first.slice(11,13));}
        setLimits({});setCommon({min:'',max:''});
      }
      if(action==='schedule'&&next.status==='scheduled')onClear();
      setPlan(next);setOpen(true);
      if(next.status==='done'||next.status==='running')setRecent(prev=>[next,...prev.filter(p=>p.id!==next.id)].slice(0,20));
      if(action==='confirm'||action==='refresh'){onRefresh(next.items.filter(r=>r.submittedTarget!=null||['sending','pending','success','expired'].includes(r.state)));if(next.status==='done')onClear();}
    }catch(e){
      setError((e as Error).message);
      // A lost browser response is not permission to repeat the write.
      if(['confirm','schedule','cancelSchedule'].includes(action)&&plan){
        try{
          const response=await fetch('/api/price-updates?id='+encodeURIComponent(plan.id),{cache:'no-store'});
          const result=await response.json() as UpdateResponse;if(response.ok&&result.plan){setPlan(result.plan);setOpen(true);if(action==='confirm')onRefresh(result.plan.items);
          if(action==='schedule'&&result.plan.status==='scheduled'){onClear();setError('');}
          if(result.plan.status==='stale')setStale(true);}
        }catch{setStale(true);}
      }
    }finally{sending.current=false;setBusy(false);onLock(false);}
  }
  const selectionChanged=!!plan&&plan.status==='preview'&&!selectionsMatchPreview(picks,plan);
  async function close(){
    if(sending.current)return;
    if(plan?.status==='preview'){
      sending.current=true;setBusy(true);
      try{setPlan(await request('cancel',plan.id));}catch{setStale(true);}
      finally{sending.current=false;setBusy(false);}
    }
    setOpen(false);
  }
  const counts=plan?priceCounts(plan.items):null;
  const reviewing=plan?.status==='preview';
  const timed=reviewing&&!!plan?.timedPreview,waiting=plan?.status==='scheduled';
  const now=useClock(open||listOpen);
  const invalidTime=!at||at<=now;
  const clockName=(status:string)=>({scheduled:'待执行',running:'执行中',done:'执行结束',stale:'未执行',cancelled:'已取消'}[status]||'待核对');
  return <section className="price-bulk-bar" aria-label="按目标价批量改价">
    <div className="price-bulk-actions">
      {picks.length>0&&<LiquidButton className="button clear-picks" disabled={busy} onClick={onClear}>清空选择</LiquidButton>}
      {plan&&<LiquidButton className="button" disabled={busy} onClick={()=>{setOpen(true);setError('');}}>查看{waiting?'定时计划':plan.status==='preview'?'上次预览':'改价结果'}</LiquidButton>}
      {recent.length>1&&<PriceHistory recent={recent} busy={busy} choose={p=>{setPlan(p);setOpen(true);setStale(false);setError('');}}/>}
      <LiquidButton className="button" disabled={busy} onClick={listClock}><History size={15}/>定时记录</LiquidButton>
      <LiquidButton className="button" disabled={busy||!permission||!picks.length||picks.length>PRICE_SELECTION_LIMIT} onClick={()=>run('preview',true)}><CalendarClock size={15}/>定时改价</LiquidButton>
      <LiquidButton className="button primary" title="先预览改价，确认后才提交到 Ozon" disabled={busy||!permission||!picks.length||picks.length>PRICE_SELECTION_LIMIT} onClick={()=>run('preview')}>按目标价改价<ChevronRight size={15} aria-hidden="true"/></LiquidButton>
    </div>
    {permission===false&&<p className="fee-caption">{isOwner?'管理员已识别。请在店铺 API 配置中重新保存 Seller 凭据，再同步价格。':'暂无改价权限，请联系改价授权管理员。'} <SyncButton className="text-button" running={permissionLoading} success={!error} busyLabel="刷新中" disabled={busy} onClick={refreshPermission}>刷新权限</SyncButton></p>}
    {permission&&!isOwner&&<p className="fee-caption">可操作 {allowedStores.length} 家店铺{picks.some(p=>!allowedStores.includes(p.storeId))?' · 未授权店铺将跳过':''}</p>}
    {picks.length>PRICE_SELECTION_LIMIT&&<p className="notice error">每次最多选择 {PRICE_SELECTION_LIMIT} 件，请分次操作。</p>}
    {busy&&!open&&<p role="status">正在核对商品…</p>}
    {error&&!open&&<p className="notice error" role="alert">{error}</p>}
    {listOpen&&<FeeDialog title="我的定时改价 · 北京时间" locked={busy} onClose={()=>{showList(false);setError('');}}>
      <div className="price-review">
        <div className="pc-line"><span>{last?'最近云端检查 '+beijingDateTime(last):'暂无云端检查记录'}</span>
          <LiquidButton className="button small" disabled={busy} onClick={listClock}>刷新记录</LiquidButton></div>
        {(!last||now-last>90*60000)&&<p className="notice error">检查延迟，暂不能新建任务</p>}
        {error&&<p role="alert" className="notice error">{error}</p>}
        {!records.length&&<p className="fee-caption">暂无计划</p>}
        <div className="pc-log">{records.map(r=><div key={r.id} className="pc-row">
          <div><strong>{r.daily?'每天 · 下次 ':r.dailyParent?'每日执行 · ':'单次 · '}{beijingDateTime(r.due)}</strong> · {r.count} 件
            <div>{r.error||(r.status==='done'?'已同步 '+r.synced+' · 待核实 '+r.pending+' · 失败 '+r.failed+' · 跳过 '+r.skipped:r.status==='scheduled'?(r.daily?'按当日折扣计算 · 超限跳过':'计划提交 '+(r.count-r.skipped)+' 件 · 仅执行一次'):'')}</div></div>
          <span className={'badge '+(r.failed||r.pending||r.status==='stale'?'amber':r.status==='scheduled'?'blue':'gray')}>{clockName(r.status)}</span>
          <LiquidButton className="button small" disabled={busy} onClick={()=>inspectClock(r.id)}>{r.status==='scheduled'?(r.daily?'详情 / 停用':'详情 / 取消'):'查看详情'}</LiquidButton>
        </div>)}</div>
        <p className="fee-caption">显示全部待执行计划和最近 30 条历史记录</p>
      </div>
    </FeeDialog>}
    {open&&plan&&counts&&<FeeDialog title={timed?'确认定时改价':reviewing?'确认按目标价改价':plan.scheduledAt?'定时改价 · '+clockName(plan.status):'批量改价结果'} locked={busy} onClose={()=>void close()}>
      <div className="price-review price-review-batch">
        {reviewing&&!timed&&<p>确认后将更新以下商品的 Ozon 销售价。</p>}
        {timed&&<div className="pc-setup">
          <div className="pc-line">
            <div className="pc-frequency" aria-label="改价频率">{[true,false].map(v=><button type="button" key={String(v)} aria-pressed={daily===v} disabled={busy||daily===v} onClick={()=>run('preview',true,v)}>{v?'每天重复':'仅一次'}</button>)}</div>
            <b>{daily?'首次执行':'执行时间'} · 北京时间</b>
            <input type="date" aria-label="改价日期" disabled={busy} min={beijingDateTime(now).slice(0,10)} value={day} onChange={e=>setDay(e.target.value)}/>
            <FilterSelect aria-label="改价整点" disabled={busy} value={hour} onValueChange={setHour}>{Array.from({length:24},(_,i)=>{
              const h=String(i).padStart(2,'0');
              return <option value={h} key={h} disabled={(scheduledTime(day,h)??0)<=now}>{h+':00'}</option>;
            })}</FilterSelect>
          </div>
          {daily?<><p>{invalidTime?'请选择未来的首次执行整点。':'从 '+beijingDateTime(at!)+' 起，每天 '+hour+':00 执行。'}按当日折扣反推售价，取整后超限、持平或数据不全则跳过。</p>
          <p>请填入允许的最低与最高售价（含边界）。更改固定目标后请重建规则，整点后 30 分钟未就绪则跳过当天。</p>
          {oneCurrency&&selected.length>1&&<div className="pc-line pc-fill"><b>批量设置 · {selected[0].currency}</b>{limitBox('','批量','min')}至{limitBox('','批量','max')}
            <LiquidButton className="button small" disabled={busy||!validRange({min:Number(common.min),max:Number(common.max)})} onClick={()=>setLimits(Object.fromEntries(selected.map(r=>[r.key,{...common}])))}>填入 {selected.length} 件</LiquidButton></div>}
          {!!boundsNeeded&&<p role="status">还有 {boundsNeeded} 件需填写有效的正整数上下限，含边界。</p>}</>:<>
          {invalidTime?<p role="alert">请选择未来的整点</p>:<p>将于 {beijingDateTime(at!)} 按下表提交价改价，超过 {PRICE_CLOCK_GRACE/60000} 分钟未启动则跳过。</p>}
          <p>到点重新核对，价格、商品或权限变化时停止。执行前可在「定时记录」取消。</p></>}
        </div>}
        {!!plan.scheduledAt&&<div className="pc-setup"><b>{plan.daily?'每天重复 · ':plan.dailyParent?'每日执行记录 · ':''}{plan.daily&&waiting?'下次执行 · ':''}北京时间 {beijingDateTime(plan.scheduledAt)}{!dailyView?' · 仅一次':''}</b>
          {waiting&&<p>{plan.daily?'已启用。每天根据最新折扣重新计算，仅在允许范围内提交。可在「定时记录」停用。':'已保存计划，尚未提交 Ozon。可在「定时记录」查看进度。'}</p>}
          {plan.scheduleError&&<p role="alert">{plan.scheduleError} · 请重新预览</p>}</div>}
        {reviewing&&picks.some(p=>!p.websiteAt||now-Date.parse(p.websiteAt)>=7200000)&&<p role="alert" className="notice amber-notice">部分网站价已超过 2 小时或缺少时间。折扣率可能已变化，建议先刷新网站价。</p>}
        <PriceRows key={plan.id+(reviewing?'preview':waiting?'waiting':'results')} plan={plan} daily={daily} dailyView={dailyView} limitBox={limitBox} range={range}/>
        {error&&<p className="notice error" role="alert">{error}</p>}
        {reviewing&&now>plan.expiresAt&&<p className="notice error">预览已过期，请关闭后重新预览。</p>}
        {(stale||selectionChanged||(plan.status==='stale'&&!plan.scheduleError))&&<p className="notice error" role="alert">预览已失效，请关闭后重新预览。</p>}
        {plan.status==='running'&&<p className="notice neutral" role="status">提交中 · 稍后刷新结果</p>}
        <PriceRules daily={dailyView}>
        <div className="modal-actions">
          <LiquidButton className="button" disabled={busy} onClick={()=>void close()}>{reviewing?'取消':'关闭'}</LiquidButton>
          {reviewing?<LiquidButton className="button primary" disabled={busy||stale||selectionChanged||!counts.ready||now>plan.expiresAt||(timed&&invalidTime)||boundsNeeded>0} onClick={()=>run(timed?'schedule':'confirm')}>{busy?'处理中…':(daily?'确认每天自动改价 ':timed?'确认定时改价 ':'统一确认改价 ')+counts.ready+' 件'}</LiquidButton>
          :waiting?<LiquidButton className="button" disabled={busy} onClick={()=>{if(window.confirm(plan.daily?'停用这条每日规则？已执行的售价不会恢复。':'取消北京时间 '+beijingDateTime(plan.scheduledAt!)+' 的整批改价计划？'))void run('cancelSchedule');}}>{plan.daily?'停用每日规则':'取消定时计划'}</LiquidButton>
          :<>
            {!plan.dailyParent&&counts.failed>0&&plan.status==='done'&&<LiquidButton className="button" disabled={busy} onClick={()=>run('retry')}>仅重试失败项（重新预览）</LiquidButton>}
            {plan.status!=='cancelled'&&plan.status!=='stale'&&<SyncButton className="button primary" running={busy&&refreshing} success={!error} busyLabel="核对中" disabled={busy} onClick={()=>run('refresh')}>刷新结果</SyncButton>}
          </>}
        </div>
        </PriceRules>
      </div>
    </FeeDialog>}
  </section>;
}

const dateFormat=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
function dateLabel(value:number|string){
  const time=new Date(value);
  return Number.isFinite(time.getTime())?dateFormat.format(time):'时间待核对';
}
type ResultGroup='all'|'ready'|'success'|'failed'|'skipped'|'pending';
const groupOf=(state:PriceState):ResultGroup=>state==='sending'||state==='expired'?'pending':state;
const rank=(state:PriceState)=>state==='failed'?0:groupOf(state)==='pending'?1:2;

function PriceHistory({recent,busy,choose}:{recent:PricePlan[];busy:boolean;choose:(plan:PricePlan)=>void}){
  return <Menu.Root modal={false}>
    <Menu.Trigger type="button" disabled={busy} aria-label="历史改价结果" className="work-filter-trigger price-history-trigger">
      <History size={15} aria-hidden="true"/><span>改价历史</span><ChevronDown size={14} aria-hidden="true"/>
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner className="work-filter-positioner" align="end" sideOffset={6} collisionPadding={8}>
        <Menu.Popup aria-label="历史改价结果" className="work-filter-panel price-history-menu">
          <div className="work-filter-options">
            {recent.map(p=>{
              const {failed,pending,expired,skipped}=priceCounts(p.items);
              const synced=p.items.filter(r=>r.state==='success').length;
              const summary=[synced+' 成功',failed?failed+' 失败':'',pending+expired?(pending+expired)+' 待核实':'',skipped?skipped+' 跳过':''].filter(Boolean).join(' · ');
              return <Menu.Item key={p.id} className="work-filter-option price-history-item" disabled={busy} onClick={()=>choose(p)}>
                <time title="北京时间">{dateLabel(p.createdAt)}</time>
                <span>{p.items.length} 件</span>
                <span className="price-history-summary" data-state={failed?'failed':pending+expired?'pending':synced?'success':'skipped'}>{summary}</span>
              </Menu.Item>;
            })}
          </div>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
}

function PriceStatus({row,waiting,checked}:{row:PriceUpdateItem;waiting:boolean;checked:string}){
  const [expanded,toggle]=useState(false);
  const id=useId();
  const problem=row.state==='failed'||row.state==='skipped';
  const message=[row.reason,row.checkError].filter((s,i,a)=>s&&a.indexOf(s)===i).join(' · ');
  const limited=/429|限流/.test(row.checkError||row.reason);
  return <>
    <div className="price-status-top">
      <span className="price-state" data-state={groupOf(row.state)}>{waiting&&row.state==='ready'?'待执行':labels[row.state]}</span>
      {message&&<button type="button" className="price-disclosure" aria-expanded={expanded} aria-controls={id} onClick={()=>toggle(!expanded)}>
        {expanded?'收起':problem?'查看原因':'详情'}<ChevronDown size={13} aria-hidden="true"/>
      </button>}
    </div>
    {message&&<div id={id} className="price-reveal" aria-hidden={!expanded}><div><p>{message}</p></div></div>}
    {!expanded&&(limited||row.state==='failed'&&message)&&<small className="price-reason-brief">{limited?'已限流，稍后重试':message}</small>}
    {checked&&<small>核实于 {checked}</small>}
  </>;
}

function PriceRules({daily,children}:{daily:boolean;children:ReactNode}){
  const [expanded,toggle]=useState(false);
  const id=useId();
  return <footer className="price-review-footer">
    <div id={id} className="price-reveal" aria-hidden={!expanded}><div><p>{daily?'当日售价 = 固定目标网站价 × 最新促销价 ÷ 最新网站价。仅最终结果四舍五入，超出范围不提交。':'本次提交价取自所需促销价，最终金额四舍五入到整数。'}工作台用平台销售价的整数值核实，待核实项仅查询。</p></div></div>
    <div className="price-review-buttons">
      <button type="button" className="price-disclosure" aria-expanded={expanded} aria-controls={id} onClick={()=>toggle(!expanded)}>改价与核实规则<ChevronDown size={14} aria-hidden="true"/></button>
      {children}
    </div>
  </footer>;
}

// Keep display order, status filters and expansion separate from the submitted plan.
function PriceRows({plan,daily,dailyView,limitBox,range}:{
  plan:PricePlan;daily:boolean;dailyView:boolean;
  limitBox:(key:string,label:string,field:'min'|'max')=>ReactNode;
  range:(key:string)=>{min:number;max:number};
}){
  const [filter,select]=useState<ResultGroup>('all');
  const scroll=useRef<HTMLDivElement>(null);
  const waiting=plan.status==='scheduled',preview=plan.status==='preview'||waiting;
  const targetLabel=daily||plan.daily?'参考售价':plan.dailyParent?'当日计算价':'本次提交价';
  const {ordered,counts,unit,commonTime}=useMemo(()=>{
    const counts:Record<ResultGroup,number>={all:plan.items.length,success:0,failed:0,skipped:0,pending:0,ready:0};
    const currencies=new Set<string>(),times=new Map<string,number>();
    for(const r of plan.items){
      counts[groupOf(r.state)]++;
      currencies.add(r.currency);
      if(r.refreshedAt){
        const stamp=dateLabel(r.refreshedAt);
        times.set(stamp,(times.get(stamp)??0)+1);
      }
    }
    const currency=currencies.size===1?plan.items[0]?.currency:'';
    const common=[...times].sort((a,b)=>b[1]-a[1])[0];
    const commonTime=common&&(plan.items.length===1||common[1]>1)?common[0]:'';
    const ordered=preview?plan.items:[...plan.items].sort((a,b)=>rank(a.state)-rank(b.state));
    return {ordered,counts,unit:currency==='RUB'?'₽':currency,commonTime};
  },[plan.items,preview]);
  const chips:[ResultGroup,string][]=[['all','全部']];
  if(preview||counts.ready)chips.push(['ready',waiting?'待执行':dailyView?'已纳入':'将提交']);
  if(!preview||counts.success)chips.push(['success','已同步']);
  if(!preview||counts.failed)chips.push(['failed','失败']);
  chips.push(['skipped','跳过']);
  if(!preview||counts.pending)chips.push(['pending','待核实']);
  const visible=filter==='all'?ordered:ordered.filter(r=>groupOf(r.state)===filter);
  const suffix=unit?' ('+unit+')':'';
  const heading=(title:string)=>title+suffix;
  return <>
    <div className="price-review-top">
      <div className="price-result-counts" role="group" aria-label="按状态筛选">
        {chips.map(([id,name])=><button key={id} type="button" data-state={id} data-empty={!counts[id]} aria-pressed={filter===id}
          onClick={()=>{select(id===filter?'all':id);if(scroll.current)scroll.current.scrollTop=0}}>
          {id!=='all'&&<i aria-hidden="true"/>}{name} <b>{counts[id]}</b>
        </button>)}
      </div>
      {commonTime&&<small>最近核实 {commonTime}（北京）</small>}
      {preview&&filter!=='all'&&<small>仅筛选显示，操作仍按整批执行</small>}
    </div>
    <div ref={scroll} className="table-scroll price-review-scroll">
      <table className="price-result-table" data-daily={dailyView}>
        <thead><tr>
          <th>货号 / 店铺</th><th className="num">{heading('当前销售价')}</th><th className="num">{heading('当前促销价')}</th>
          <th className="num">{heading(targetLabel)}</th>
          {dailyView&&<><th className="num">{heading('固定目标网站价')}</th><th className="num">{heading('允许售价范围')}</th></>}
          <th className="num" title="相对当前促销价">{heading('涨跌')}</th><th>状态</th>
        </tr></thead>
        <tbody>{visible.map(r=>{
          const checked=r.refreshedAt?dateLabel(r.refreshedAt):'';
          const code=unit?'':' '+(r.currency||'币种待核对');
          const value=(n:number|null|undefined)=>n==null?'—':amount(n)+code;
          return <tr key={r.key} data-state={groupOf(r.state)}>
            <td className="price-item-info">
              <div><strong title={r.offer}>{r.offer||'缺少货号'}</strong><span className="price-store-name" title={r.storeName}>{r.storeName}</span></div>
              <small>{r.sku?'SKU '+r.sku:'SKU 未核对'}</small>
            </td>
            <td data-label={heading('当前销售价')} className="num">{r.currentSale==null?'未提供':value(r.currentSale)}</td>
            <td data-label={heading('当前促销价')} className="num">{value(roundSalePrice(r.current))}</td>
            <td data-label={heading(targetLabel)} className="num">{r.state==='skipped'&&!plan.dailyParent?'—':plan.roundingRule===SALE_PRICE_ROUNDING?
              <PromoPrice current={r.current} required={r.submittedTarget??r.target} currency={r.currency} hideUnit={!!unit}/>:<strong>{value(r.submittedTarget??r.target)}</strong>}
              {dailyView&&r.pick.site&&r.pick.promo?<small>折扣 {amount((1-r.pick.site/r.pick.promo)*100)}%</small>:null}
            </td>
            {dailyView&&<><td className="num" data-label={heading('固定目标网站价')}>{value(r.pick.target)}</td>
              <td className="num price-range-cell" data-label={heading('允许售价范围')}>{daily&&r.state==='ready'?<>
                <div className="pc-range">{limitBox(r.key,r.storeName+' '+r.offer,'min')}至{limitBox(r.key,r.storeName+' '+r.offer,'max')}{code}</div>
                {validRange(range(r.key))&&!inRange(r.target,range(r.key))&&<small>按当前折扣将跳过</small>}
              </>:r.range?r.range.min+' – '+r.range.max+code:'—'}</td></>}
            <td data-label={heading('涨跌')} className={'num price-change '+(r.delta===null||r.delta===0?'':r.delta>0?'target-up':'target-down')}>
              {r.delta===null?'—':(r.delta>0?'+':'')+value(r.delta)}
            </td>
            <td className="price-result-reason"><PriceStatus row={r} waiting={waiting} checked={checked===commonTime?'':checked}/></td>
          </tr>;
        })}</tbody>
      </table>
      {!visible.length&&<p className="price-no-results" role="status">没有符合该状态的商品</p>}
    </div>
  </>;
}
