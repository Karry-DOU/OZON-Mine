'use client';
import {TableSkeleton} from './table-skeleton';
import type {ScopeMatch} from '../lib/inventory-types';
import {useRetryTime} from './use-clock';
import {createPortal} from 'react-dom';
import {SyncButton} from './sync-button';
import {FilterSelect} from './filter-select';
import {SkuCategoryFilter,useSkuCategories} from './sku-category-context';
import {LiquidButton} from './liquid-controls';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {BulkPriceActions} from './bulk-price-actions';
import type {PricePick} from '../lib/price-update';
import {PromoPrice} from './promo-price';
import {ChevronDown,RefreshCw,Save,Search} from 'lucide-react';
import {runPriceSync} from './price-sync-client';
import {PriceRequestStats} from './price-request-stats';
import {projection,type PriceRow} from '../lib/pricing';
import {amountsFor,type FeeRecord} from '../lib/profit';
import {FeeDialog,ProfitValue,SimpleSummary} from './price-fees';
import {DiscountHistory,SheetDetail,SheetProfitValue} from './sheet-analysis';
import {discountRatio,type SheetModel} from '../lib/sheet-profit';
import {TargetPriceEditor} from './target-price-editor';
import {ManufacturerPriceEditor} from './manufacturer-price-editor';
import {dirtyTargets,saveTargetDrafts,targetSettingWriter,type TargetDraft,type ManufacturerPrice,type ManufacturerChange} from '../lib/price-editing';
type PageWriter={count:number;blocked:boolean;run:()=>Promise<boolean>};
type TargetBatch={count:number;blocked:boolean;running:boolean;submit:()=>void;register:(id:string,writer:PageWriter|null)=>void};
import {roundSalePrice} from '../lib/price-rounding';
type StoreChoice={id:string;name:string;enabled:boolean;keyConfigured?:boolean};
type Target={offer:string;currency:string;amount:number};
type PriceStatus={offer:string;state:string;reason:string;refreshedAt?:string;checkError?:string;checkedBase?:number|null};
type SyncState='cached'|'syncing'|'rate_limited'|'error'|'ok'|'idle';
type View={priceUpdates?:PriceStatus[];pendingPrices?:string[];syncError?:string;issueStage?:string|null;syncState?:SyncState;retryAt?:string|null;promoRetryAt?:string|null;siteAt?:string|null;promoAt?:string|null;snapshot:{at:string;rows:PriceRow[]}|null;targets:Target[];manufacturerPrices?:ManufacturerPrice[];costs:FeeRecord[];models:SheetModel[];alertPercent:number};
type ChangedProduct=Pick<PricePick,'storeId'|'offer'>;
const localTime=(value:string)=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const num=(v:number|null)=>v===null?'—':v.toLocaleString('zh-CN',{maximumFractionDigits:2});
const money=(v:number|null,unit:string,headerUnit:string)=>v===null?'—':num(v)+(unit===headerUnit&&unit?'':' '+(unit||'币种待核对'));
const currencySymbols:Record<string,string>={RUB:'₽',USD:'$',CNY:'¥',EUR:'€',KZT:'₸'};
function commonUnit(units:string[]){
  return units.length&&units.every(unit=>unit===units[0])?units[0]:'';
}
function heading(name:string,unit:string){
  return unit?name+' ('+(currencySymbols[unit]??unit)+')':name;
}
function Placeholder({reason}:{reason:string}){
  return <span className="price-placeholder" title={reason} aria-label={reason}>—</span>;
}

type Summary={priceUnit:string;profitUnit:string;offers:string[];total:number;at?:string;status:string;issue:string;loaded:boolean;busy:boolean;selected:number;all:boolean};
type Controls={sync:()=>Promise<void>;select:(checked:boolean)=>void};
type Shared={priceUnit:string;profitUnit:string;query:string;product:string;start:number;end:number;tools:HTMLElement|null;scopeKey:string;publish:(id:string,info:Summary,actions:Controls)=>void};
export function PricesPanel({stores,matches,shop,setShop,scopeKey}:{matches?:ScopeMatch;stores:StoreChoice[];shop:string;setShop:(name:string)=>void;scopeKey:string}){
  const [category,setCategory]=useState('');
  const enabled=stores.filter(s=>s.enabled);
  const [query,setQuery]=useState(''),[product,setProduct]=useState(''),[page,setPage]=useState(0);
  const [tools,setTools]=useState<HTMLDivElement|null>(null);
  const controls=useRef(new Map<string,Controls>());
  const grid=useRef<HTMLDivElement>(null);
  const [info,setInfo]=useState<Record<string,Summary>>({});
  const publish=useCallback((id:string,value:Summary,actions:Controls)=>{
    controls.current.set(id,actions);
    setInfo(old=>JSON.stringify(old[id])===JSON.stringify(value)?old:{...old,[id]:value});
  },[]);
  const [progress,setProgress]=useState<number|null>(null);
  const [finished,setFinished]=useState(false);
  const [selections,setSelections]=useState(new Map<string,PricePick[]>());
  const [locked,setLocked]=useState(false),[refreshOffers,setRefreshOffers]=useState(new Map<string,string[]>()),[clearVersion,setClearVersion]=useState(0);
  const writers=useRef(new Map<string,PageWriter>()),batchLock=useRef(false);
  const [running,setRunning]=useState(false);
  const [totals,setTotals]=useState({count:0,blocked:false});
  const register=useCallback((id:string,writer:PageWriter|null)=>{
    const previous=writers.current.get(id);
    if(writer)writers.current.set(id,writer);else writers.current.delete(id);
    if(previous?.count===writer?.count&&previous?.blocked===writer?.blocked)return;
    const pages=[...writers.current.values()];
    const count=pages.reduce((n,p)=>n+p.count,0),blocked=pages.some(p=>p.count>0&&p.blocked);
    setTotals(old=>old.count===count&&old.blocked===blocked?old:{count,blocked});
  },[]);
  async function submit(){
    const pages=[...writers.current.values()].filter(p=>p.count);
    if(locked||batchLock.current||!pages.length||pages.some(p=>p.blocked))return;
    batchLock.current=true;setRunning(true);
    try{await Promise.all(pages.map(p=>p.run()));}
    finally{batchLock.current=false;setRunning(false);}
  }
  const onSelection=useCallback((id:string,picks:PricePick[])=>setSelections(prev=>{
    if(JSON.stringify(prev.get(id)||[])===JSON.stringify(picks))return prev;
    return new Map(prev).set(id,picks);
  }),[]);
  const onRefresh=useCallback((affected:ChangedProduct[])=>{
    const offers=new Map<string,string[]>();
    for(const item of affected){
      const list=offers.get(item.storeId)??[];
      list.push(item.offer);offers.set(item.storeId,list);
    }
    setRefreshOffers(offers);
  },[]);
  const onClear=useCallback(()=>{setSelections(new Map());setClearVersion(v=>v+1);},[]);
  const [previous,setPrevious]=useState({scopeKey,query,category,product});
  if(previous.scopeKey!==scopeKey){
    setProduct('');setQuery('');setPage(0);onClear();
    setPrevious({scopeKey,query:'',category,product:''});
  }else if(previous.query!==query||previous.category!==category||previous.product!==product){
    setPage(0);onClear();setPrevious({scopeKey,query,category,product});
  }
  const included=enabled.filter(s=>!shop||s.name===shop);
  const picks=included.flatMap(s=>selections.get(s.id)??[]);
  const available=enabled.filter(s=>s.keyConfigured!==false);
  const syncing=progress!==null;
  const total=included.reduce((n,s)=>n+(info[s.id]?.total??0),0);
  const last=Math.max(0,Math.ceil(total/40)-1),current=Math.min(page,last);
  useLayoutEffect(()=>{
    if(grid.current)grid.current.scrollTop=0;
  },[current,scopeKey,shop,category,product,query]);
  const offers=[...new Set(included.flatMap(s=>info[s.id]?.offers??[]))].sort((a,b)=>a.localeCompare(b,'zh'));
  const cached=enabled.filter(s=>info[s.id]?.at);
  const ready=enabled.every(s=>info[s.id]?.loaded);
  const visible=included.map(s=>info[s.id]).filter(summary=>summary?.selected);
  const priceUnit=commonUnit(visible.map(s=>s.priceUnit));
  // Spreadsheet profit is calculated in CNY even for a RUB offer.
  const profitUnit=priceUnit?commonUnit(visible.map(s=>s.profitUnit)):'';
  const headings=['选择','店铺 / 货号','分类',heading('网站价格',priceUnit),heading('当前促销价',priceUnit),
    heading('当前毛利 / 毛利率',profitUnit),'折扣率',heading('固定目标网站价',priceUnit),
    heading('所需促销价',priceUnit),heading('目标毛利 / 毛利率',profitUnit),'偏差'];
  const allChecked=enabled.some(s=>info[s.id]?.selected)&&enabled.every(s=>!info[s.id]?.selected||info[s.id]?.all);
  const blocked=locked||running||syncing||enabled.some(s=>info[s.id]?.busy);
  const issues=enabled.filter(s=>info[s.id]?.issue);
  async function syncAll(){
    if(blocked||!ready)return;
    setProgress(0);setFinished(false);onClear();
    let done=0;
    try{
      await Promise.all(available.map(async s=>{
        await controls.current.get(s.id)?.sync();
        setProgress(++done);
      }));
      setFinished(true);
    }finally{setProgress(null)}
  }
  if(!enabled.length)return <p className="notice neutral">请先启用一家店铺。</p>;
  const offsets=[0];
  for(const store of enabled)offsets.push(offsets[offsets.length-1]+(info[store.id]?.total??0));
  const syncStatus=syncing?'同步进度 '+progress+' / '+available.length:!ready?'正在读取已保存的价格…':
    '已有 '+cached.length+' / '+enabled.length+' 家店铺的价格记录'+(available.length<enabled.length?' · '+(enabled.length-available.length)+' 家未配置 Seller API':'');
  return <div id="price-workspace">
    <section className="prices-unified" aria-label="全部店铺价格">
      <fieldset className="price-category-toolbar work-filter-surface" disabled={locked}>
        <label className="price-search"><Search size={15} aria-hidden="true"/><input type="search" aria-label="搜索货号或 SKU" placeholder="搜索货号或 SKU" value={query} onChange={e=>{setQuery(e.target.value);setProduct('')}}/></label>
        <FilterSelect aria-label="价格监控店铺" value={shop} onValueChange={setShop}><option value="">全部店铺</option>{enabled.map(s=><option key={s.id} value={s.name}>{s.name}</option>)}</FilterSelect>
        <SkuCategoryFilter value={category} onChange={v=>{setCategory(v);setProduct('')}}/>
        <FilterSelect aria-label="具体产品" value={product} onValueChange={setProduct}><option value="">全部产品</option>{offers.map(o=><option key={o} value={o}>{o}</option>)}</FilterSelect>
      </fieldset>
      <details className="price-sync-list">
        <summary title={syncStatus}>同步详情
          <span className="sync-coverage" data-issue={!!issues.length} role="status">
            {issues.length?issues.length+' 家需处理':syncing?progress+' / '+available.length:ready?cached.length+' / '+enabled.length:'读取中'}
          </span><ChevronDown size={14} aria-hidden="true"/>
        </summary>
        <div className="price-sync-breakdown"><p>{syncStatus}</p>
          {enabled.map(s=><div key={s.id}><b>{s.name}</b><span>{info[s.id]?.at?localTime(info[s.id].at!):'暂无记录'}</span><span>{info[s.id]?.issue||(!s.keyConfigured?'未配置 Seller API':info[s.id]?.status)}</span></div>)}
        </div>
      </details>
      <SyncButton className="button" running={syncing} progress={syncing?progress/Math.max(1,available.length):undefined} success={finished&&!issues.length&&available.every(s=>info[s.id]?.status==='已同步')} busyLabel="同步中" disabled={!ready||blocked||!available.length} onClick={syncAll}><RefreshCw size={16}/>同步全部店铺</SyncButton>
    </section>
    <section className="panel price-panel">
      <div className="price-actions">
        <fieldset className="selection-toolbar" disabled={locked}>
          <label><input type="checkbox" checked={allChecked} disabled={!total||syncing} onChange={e=>enabled.forEach(s=>controls.current.get(s.id)?.select(e.target.checked))}/> 全选当前页</label>
          <span className="price-count" aria-live="polite">共 {total} 条{picks.length>0&&<b>已选 {picks.length} 条</b>}</span>
          <LiquidButton className="button save-targets" data-dirty={totals.count>0} disabled={!totals.count||totals.blocked||blocked}
            title="仅保存当前页目标价，不提交改价" onClick={submit}>
            <Save size={15} aria-hidden="true"/>{running?'保存中…':'保存目标价'}
            {totals.count>0&&<span className="draft-count">{totals.count}</span>}
          </LiquidButton>
        </fieldset>
        <BulkPriceActions picks={picks} onRefresh={onRefresh} onLock={setLocked} onClear={onClear}/>
      </div>
      <fieldset disabled={locked} className="price-store-group">
        <div ref={grid} hidden={!ready&&!total} className="table-scroll price-grid" data-inline-currency={!priceUnit} tabIndex={0} role="region" aria-label="商品价格明细">
          <table><thead><tr>{headings.map((label,i)=><th scope="col" key={i} className={i>=3?'num':undefined}>{label}</th>)}</tr></thead>
            {enabled.map((s,index)=>{
              const start=current*40-offsets[index];
              return <StorePrices key={s.id} shared={{priceUnit,profitUnit,query,product,start,end:start+40,tools,scopeKey,publish}} matches={matches} batch={{...totals,running,submit,register}} category={category} id={s.id} name={s.name} onSelection={onSelection} refreshOffers={refreshOffers.get(s.id)} clearVersion={clearVersion}/>
            })}
          </table>
        </div>
        {!total&&(!ready?<TableSkeleton columns={11} rows={8} hasCheckbox label="正在读取价格"/>:
          <p className="ads-empty">{cached.length?'没有匹配的货号，请调整筛选条件':'暂无价格记录'}</p>)}
        <div className="table-foot"><span>共 {total} 条</span><div><button disabled={!current} onClick={()=>setPage(current-1)}>上一页</button><span>{current+1} / {last+1}</span><button disabled={current===last} onClick={()=>setPage(current+1)}>下一页</button></div></div>
        <div className="price-store-tools" ref={setTools}/>
      </fieldset>
    </section>
  </div>;
}

function StorePrices({matches,shared,batch,category,id,name,onSelection,refreshOffers,clearVersion}:{matches?:ScopeMatch;shared:Shared;batch:TargetBatch;category:string;id:string;name:string;onSelection:(id:string,picks:PricePick[])=>void;refreshOffers?:string[];clearVersion:number}){
  const {priceUnit,profitUnit,query,product,start,end,tools,scopeKey,publish}=shared;
  const categories=useSkuCategories();
  const categoryStyles=useMemo(()=>{
    const categoriesById=[...(categories.data?.categories??[])].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    return new Map(categoriesById.map(({name},i)=>[name,{'--category-tone':'0.125 '+((255+i*137.508)%360)} as CSSProperties]));
  },[categories.data]);
  const skusByOffer=useMemo(()=>{
    const result=new Map<string,string[]>();
    for(const item of categories.data?.products??[]){
      if(item.storeId!==id||item.cataloged===false||!item.offer||!categories.matches(category,id,item.offer,item.sku))continue;
      const skus=result.get(item.offer);
      if(skus)skus.push(item.sku);
      else result.set(item.offer,[item.sku]);
    }
    return result;
  },[categories,category,id]);
  const [data,setData]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [drafts,setDrafts]=useState(new Map<string,string>()),[saving,setSaving]=useState(false);
  const [targetErrors,setTargetErrors]=useState(new Map<string,string>()),[receipt,setReceipt]=useState('');
  const savingTargets=useRef(false);
  const lifecycle=useRef<AbortController|null>(null);
  const syncing=useRef(false);
  const checking=useRef(false);
  const [checkDone,setCheckDone]=useState(false);
  const [checkingOffer,setCheckingOffer]=useState<string>();
  const [rechecking,setRechecking]=useState(false);
  const [syncProblem,setSyncProblem]=useState<{detail:string;limited:boolean;retryAt?:string}|null>(null);
  const retryAt=syncProblem?.retryAt??data?.retryAt;
  const now=useRetryTime(retryAt,data?.promoRetryAt);
  const cooling=Date.parse(retryAt??'')>now;
  const promoBlocked=Date.parse(data?.promoRetryAt??'')>now;

  const [detailOffer,setDetailOffer]=useState('');
  const [picked,setPicked]=useState(new Set<string>());
  const [manufacturerEditing,setManufacturerEditing]=useState<{offer:string;amount:number|null}[]|null>(null);
  const [message,setMessage]=useState('');
  const api=useCallback(async function request<T=View>(body?:Record<string,unknown>,signal=lifecycle.current?.signal){
    const response=await fetch('/api/prices?id='+encodeURIComponent(id),{signal,cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,id})}:{})});
    const value=await response.json() as T & {error?:string;rateLimited?:boolean;retryAt?:string};
    if(!response.ok)throw Object.assign(new Error(value.error||'价格请求失败'),{limited:response.status===429||value.rateLimited,retryAt:value.retryAt});
    return value;
  },[id]);
  const targetWriter=useRef<ReturnType<typeof targetSettingWriter>|null>(null);
  async function sync(force=false,signal=lifecycle.current?.signal){
    if(!signal||signal.aborted||syncing.current)return;
    syncing.current=true;
    setBusy(true);setError('');setMessage('');setSyncProblem(null);
    try{
      const result=await runPriceSync(id,force,signal,body=>api(body,signal),navigator.locks);
      const view:View=await api(undefined,signal);
      setData(view);
      const success=!result.pending&&!result.error&&!result.rateLimited&&view.syncState==='ok';
      if(force&&success)setMessage('已更新 API 返回的价格');
      if(result.error||result.rateLimited)setSyncProblem({limited:!!result.rateLimited,detail:result.error??'',retryAt:result.retryAt});
      window.dispatchEvent(new CustomEvent('kroom:price-reconciled',{detail:{id}}));
    }catch(cause){const e=cause as Error & {limited?:boolean;retryAt?:string};if(!signal.aborted)setSyncProblem({limited:!!e.limited,detail:e.message,retryAt:e.retryAt});}finally{syncing.current=false;if(!signal.aborted)setBusy(false);}
  }
  async function recheck(offer?:string){
    if(checking.current||syncing.current)return;
    checking.current=true;setRechecking(true);setCheckingOffer(offer);setCheckDone(false);setError('');setMessage('');setSyncProblem(null);
    try{
      const result=await api<{view:View;busy?:boolean}>({action:'recheck',...(offer?{offers:[offer]}:{})});
      setData(result.view);
      if(result.rateLimited)setSyncProblem({limited:true,detail:result.error??'',retryAt:result.retryAt});
      else if(result.busy)setMessage('核实中');
      else {setCheckDone(!result.error);setMessage('核实完成，结果见商品状态');}
      window.dispatchEvent(new CustomEvent('kroom:price-reconciled',{detail:{id}}));
    }catch(cause){const e=cause as Error & {limited?:boolean;retryAt?:string};if(e.limited)setSyncProblem({limited:true,detail:e.message,retryAt:e.retryAt});else setError('核实失败 · '+e.message);}
    finally{checking.current=false;setRechecking(false);}
  }
  useEffect(()=>{
    const control=new AbortController();lifecycle.current=control;
    api(undefined,control.signal).then((value:View)=>{if(!control.signal.aborted){setData(value);}}).catch(e=>{if(!control.signal.aborted)setError(e.message);});
    // A cost edit in another tab only refreshes the local fee inputs, never the Ozon snapshot.
    let version=0;
    const costsChanged=(event:StorageEvent)=>{
      if(event.key!=='kroom:cost-revision')return;
      const request=++version;
      api(undefined,control.signal).then((next:View)=>{
        if(!control.signal.aborted&&request===version)setData(old=>old?{...old,costs:next.costs,models:next.models}:next);
      }).catch(e=>{if(!control.signal.aborted)setError('成本刷新失败 · '+e.message);});
    };
    window.addEventListener('storage',costsChanged);
    return ()=>{control.abort();window.removeEventListener('storage',costsChanged);};
  },[api]);
  const priceStatuses=new Map(data?.priceUpdates?.map(p=>[p.offer,p]));
  const targets=useMemo(()=>new Map(data?.targets.map(t=>[t.offer,t])),[data?.targets]);
  const manufacturerPrices=new Map(data?.manufacturerPrices?.map(t=>[t.offer,t]));
  const costs=new Map(data?.costs?.map(c=>[c.offer,c]));
  const rows=useMemo(()=>(data?.snapshot?.rows??[]).filter(row=>!matches||matches({storeId:id,offer:row.offer,skus:skusByOffer.get(row.offer)})),[data?.snapshot?.rows,matches,id,skusByOffer]);
  const models=new Map(data?.models?.map(m=>[m.offer,m]));
  const focus=rows.find(r=>r.offer===detailOffer);
  async function updateManufacturerPrices(records:ManufacturerChange[]){
    await api({action:'manufacturer-prices',records});
    setData(current=>{
      if(!current)return current;
      const prices=new Map((current.manufacturerPrices??[]).map(r=>[r.offer,r]));
      for(const record of records){
        if(record.amount===null)prices.delete(record.offer);
        else prices.set(record.offer,{...record,amount:record.amount,currency:'RUB'});
      }
      return {...current,manufacturerPrices:[...prices.values()]};
    });
    setMessage('已更新 '+records.length+' 个货号的厂家控价（仅作参考）');
  }
  const targetValue=useCallback((row:PriceRow)=>{
    const saved=targets.get(row.offer);
    return Number(drafts.get(row.offer)??(saved?.currency===row.siteCurrency?saved.amount:0))||null;
  },[drafts,targets]);
  const choices=useMemo(()=>{
    const categoryRows=category?rows.filter(row=>categories.matches(category,id,row.offer)):rows;
    const needle=query.trim().toLowerCase();
    return categoryRows.filter(r=>!needle||r.offer.toLowerCase().includes(needle)||skusByOffer.get(r.offer)?.some(sku=>sku.toLowerCase().includes(needle)));
  },[category,rows,categories,id,query,skusByOffer]);
  const filtered=useMemo(()=>choices.filter(r=>!product||r.offer===product),[choices,product]);
  const manufacturerChecked=rows.filter(row=>picked.has(row.offer)&&(row.siteCurrency==='RUB'||row.promoCurrency==='RUB'));
  const pageRows=filtered.slice(Math.max(0,start),Math.max(0,end));
  const [lastClear,setLastClear]=useState(clearVersion);
  if(lastClear!==clearVersion){setLastClear(clearVersion);setPicked(new Set());setDetailOffer('')}
  else if(category&&data?.snapshot&&picked.size){
    const next=new Set([...picked].filter(offer=>categories.matches(category,id,offer)));
    if(next.size!==picked.size)setPicked(next);
  }
  useEffect(()=>{
    if(!refreshOffers?.length)return;
    const control=new AbortController(),affected=new Set(refreshOffers);
    api<{rows:PriceRow[];pendingPrices:string[];priceUpdates:PriceStatus[]}>({action:'cached-items',offers:[...affected]},control.signal).then((value:{rows:PriceRow[];pendingPrices:string[];priceUpdates:PriceStatus[]})=>{
      const fetched=new Map(value.rows.map(row=>[row.offer,row]));
      setData(old=>old?{...old,snapshot:old.snapshot?{...old.snapshot,rows:old.snapshot.rows.map(row=>fetched.get(row.offer)??row)}:null,
        pendingPrices:[...(old.pendingPrices??[]).filter(v=>!affected.has(v)),...value.pendingPrices],
        priceUpdates:[...(old.priceUpdates??[]).filter(r=>!affected.has(r.offer)),...value.priceUpdates]}:old);
    }).catch((e:Error)=>{if(!control.signal.aborted)setError(e.message);});
    return ()=>control.abort();
  },[api,refreshOffers]);
  useEffect(()=>{
    onSelection(id,filtered.filter(r=>picked.has(r.offer)).map(r=>{
      const target=targetValue(r);
      return {websiteAt:data?.siteAt,storeId:id,offer:r.offer,site:r.site,promo:r.promo,siteCurrency:r.siteCurrency,promoCurrency:r.promoCurrency,target,required:projection(r,target).required};
    }));
  },[id,data?.siteAt,filtered,targetValue,picked,onSelection,scopeKey]);
  const pendingTargets=dirtyTargets(pageRows,drafts,targets);
  const dirty=new Set(pendingTargets.map(t=>t.offer));
  function edit(offer:string,value:string,saved:string){
    setReceipt('');
    setTargetErrors(prev=>{if(!prev.has(offer))return prev;const next=new Map(prev);next.delete(offer);return next;});
    setDrafts(prev=>{const next=new Map(prev);
      if(value===saved)next.delete(offer);else next.set(offer,value);
      return next;
    });
  }
  async function save(entries:TargetDraft[]):Promise<boolean>{
    if(!entries.length||savingTargets.current||busy||rechecking||batch.running)return false;
    savingTargets.current=true;setSaving(true);setReceipt('');
    try{
      const {saved,errors}=await saveTargetDrafts(targetWriter.current??=targetSettingWriter(body=>api(body)),entries);
      setData(current=>current?{...current,targets:[...current.targets.filter(t=>!saved.has(t.offer)),
        ...[...saved.values()].flatMap(t=>t.amount===null?[]:[{...t,amount:t.amount}])]}:current);
      setDrafts(prev=>{
        const next=new Map(prev);
        for(const {offer,value} of entries)if(saved.has(offer)&&next.get(offer)===value)next.delete(offer);
        return next;
      });
      setTargetErrors(prev=>{
        const next=new Map([...prev,...errors]);
        for(const offer of saved.keys())next.delete(offer);
        return next;
      });
      setReceipt('已保存 '+saved.size+' 项'+(errors.size?' · '+errors.size+' 项失败':''));
      return errors.size===0;
    }finally{savingTargets.current=false;setSaving(false);}
  }
  const editingLocked=busy||saving||rechecking||batch.running;
  const {register}=batch;
  useLayoutEffect(()=>{
    register(id,{count:pendingTargets.length,blocked:editingLocked,run:()=>save(pendingTargets)});
  });
  useLayoutEffect(()=>()=>register(id,null),[id,register]);
  const wasLimited=syncProblem?.limited||data?.syncState==='rate_limited';
  const limited=wasLimited&&cooling;
  const syncFailed=!!(syncProblem&&!syncProblem.limited)||data?.syncState==='error';
  const stage=syncProblem&&syncProblem.detail!==data?.syncError?null:data?.issueStage;
  const syncLabel=busy?'同步中':limited?(stage?stage+' · ':'')+'已限流，稍后重试':syncFailed?(stage??'同步')+'失败 · 重试':wasLimited||data?.syncState==='cached'?'已缓存 · 可重试':data?.syncState==='syncing'?'报表生成中':data?.snapshot?'已同步':'待同步';
  const detail=wasLimited&&!cooling?'上次同步受限，保留最近成功数据。':syncProblem?.detail||data?.syncError;
  const pendingCount=(data?.priceUpdates??[]).filter(item=>['pending','sending','expired'].includes(item.state)).length;
  useLayoutEffect(()=>{
    publish(id,{
      priceUnit:commonUnit(pageRows.flatMap(row=>[row.siteCurrency,row.promoCurrency])),
      profitUnit:commonUnit(pageRows.map(row=>row.promoCurrency==='RUB'&&models.has(row.offer)?'CNY':row.promoCurrency)),
      offers:choices.map(r=>r.offer),total:filtered.length,at:data?.siteAt||data?.snapshot?.at,status:syncLabel,issue:error||detail||'',loaded:!!data||!!error,busy:busy||saving||rechecking,selected:pageRows.length,all:pageRows.every(r=>picked.has(r.offer))},{
      sync:()=>sync(true),
      select:checked=>setPicked(old=>{
        const next=new Set(old);
        for(const r of pageRows)if(checked)next.add(r.offer);else next.delete(r.offer);
        return next;
      })
    });
  });
  return <>
    <tbody>{pageRows.map(row=>{
      const status=priceStatuses.get(row.offer);
      const pending=status?['pending','sending','ready'].includes(status.state):data?.pendingPrices?.includes(row.offer);
      const target=targets.get(row.offer);
      const saved=target?.currency===row.siteCurrency?String(target.amount):'';
      const value=drafts.get(row.offer)??saved;
      const calc=projection(row,value?Number(value):null);
      const values=amountsFor(row,costs.get(row.offer));
      const model=row.promoCurrency==='RUB'?models.get(row.offer):undefined;
      const label=categories.label(id,row.offer);
      const skuText=skusByOffer.has(row.offer)?'SKU '+skusByOffer.get(row.offer)!.join('、'):'';
      const profit=(price:number|null,empty:string)=>model
        ?<SheetProfitValue price={price} model={model} hideUnit={profitUnit==='CNY'}/>
        :<ProfitValue price={price} values={values} unit={row.promoCurrency} hideUnit={!!profitUnit&&profitUnit===row.promoCurrency} empty={empty}/>;
      return <tr key={row.offer}>
      <td><input type="checkbox" aria-label={'选择 '+name+' '+row.offer} checked={picked.has(row.offer)} onChange={e=>{
        const next=new Set(picked);
        if(e.target.checked)next.add(row.offer);else next.delete(row.offer);
        setPicked(next);
      }}/></td>
      <td>
        <div className="price-identity">
          <button className="fee-offer" title={row.offer+' · 查看扣费与折扣历史'} onClick={()=>{setMessage('');setDetailOffer(row.offer);}}>{row.offer}</button>
          <span className="price-store-name" title={name}>{name}</span>
        </div>
        <div className="price-identifiers">
          {skuText&&<small className="price-sku-list" title={skuText}>{skuText}</small>}
          {model&&<small>原表测算</small>}
        </div>
      </td>
      <td><span className="sku-category-chip" title={label} style={categoryStyles.get(label)}>{label}</span></td>
      <td className="num">{money(row.site,row.siteCurrency,priceUnit)}</td>
      <td className="num">{money(roundSalePrice(row.promo),row.promoCurrency,priceUnit)}
        {row.base!=null&&num(row.base)!==num(roundSalePrice(row.promo))&&<small>销售价 {money(row.base,row.promoCurrency,priceUnit)}</small>}
        {pending&&<small className="price-state state-pending">改价待核实</small>}
        {status?.state==='success'&&<small className="price-state state-success">改价已同步</small>}
        {status?.state==='failed'&&<><small className="price-state state-failed">改价失败 · 可重新预览</small>{status.reason&&<details className="operation-details"><summary>查看原因</summary><p>{status.reason}</p></details>}</>}
        {status?.state==='expired'&&<small className="price-state state-expired">未确认 · 可重新预览</small>}
        {(pending||status?.state==='expired')&&<div className="price-confirmation-note">
          {/429|限流/.test(status?.checkError||status?.reason||'')&&<small>已限流，稍后重试</small>}
          <small>{status?.refreshedAt?'最近核实 '+localTime(status.refreshedAt):'尚未核实'}</small>
          <SyncButton className="text-button" type="button" running={rechecking&&checkingOffer===row.offer} success={checkDone&&checkingOffer===row.offer} busyLabel="核实中" disabled={busy||rechecking||promoBlocked} onClick={()=>void recheck(row.offer)}>重新核实</SyncButton>
          {(status?.reason||status?.checkError)&&<details className="operation-details"><summary>查看详情</summary><p>{status.reason||status.checkError}</p></details>}
        </div>}</td>
      <td className="num">{profit(row.promo,'待同步价格')}</td>
      <td className="num">{calc.discount===null?<Placeholder reason="折扣率待核对"/>:num(discountRatio(row.site!,row.promo!))+'%'}</td>
      <td className="num">
        <TargetPriceEditor key={id+':'+row.offer} offer={row.offer} currency={row.siteCurrency} hideUnit={!!priceUnit&&row.siteCurrency===priceUnit}
          value={value} dirty={dirty.has(row.offer)} error={targetErrors.get(row.offer)} disabled={editingLocked}
          manufacturer={manufacturerPrices.get(row.offer)} onChange={value=>edit(row.offer,value,saved)}
          onSave={()=>save(pendingTargets.filter(t=>t.offer===row.offer))}/>
      </td>
      <td className="num required-sale">{calc.required===null?<Placeholder reason={value?'暂无法判断':'待设目标价'}/>:
        <PromoPrice current={row.promo} required={calc.required} currency={row.promoCurrency} hideUnit={!!priceUnit&&row.promoCurrency===priceUnit}/>}</td>
      <td className="num">{calc.required===null?<Placeholder reason={value?'待核对价格':'待设目标价'}/>:profit(calc.required,'待核对价格')}</td>
      <td className="num">{calc.deviation===null?<Placeholder reason="暂无偏差"/>:
        <span className={calc.flag?'price-deviation alert-deviation':'price-deviation'} title={calc.flag?'超出 3%':undefined}>
          {(calc.deviation>0?'+':'')+num(calc.deviation)+'%'}
        </span>}</td>
      </tr>;
    })}</tbody>
    {tools&&createPortal(<>
      {receipt&&<p role="status">{name} · {receipt}</p>}
      {message&&<p role="status">{name} · {message}</p>}
      {error&&<p role="alert">{name} · {error}</p>}
      {manufacturerChecked.length>0&&<LiquidButton className="button" disabled={manufacturerChecked.length>1000||saving} onClick={()=>setManufacturerEditing(manufacturerChecked.map(row=>({offer:row.offer,amount:manufacturerPrices.get(row.offer)?.amount??null})))}>{name} · 设置已选 RUB 商品厂家控价</LiquidButton>}
      {(pendingCount>0||rechecking)&&<SyncButton className="button" running={rechecking&&!checkingOffer} success={checkDone} busyLabel="核实中" disabled={busy||rechecking||promoBlocked} onClick={()=>void recheck()}>{name} · 核实待处理改价</SyncButton>}
      {!!filtered.length&&<details className="operation-details"><summary>{name} · 价格预警及请求统计</summary>
    <PriceRequestStats id={id}/></details>}
    {manufacturerEditing&&<ManufacturerPriceEditor lines={manufacturerEditing} store={name} onSave={updateManufacturerPrices} onClose={()=>setManufacturerEditing(null)}/>}
    {focus&&(()=>{
      const model=focus.promoCurrency==='RUB'?models.get(focus.offer):undefined;
      const required=projection(focus,targetValue(focus)).required;
      const sheet=<SheetDetail key={focus.offer+JSON.stringify(model?.inputs)} row={focus} model={model} required={required}/>;
      const detail=<>
        {model?sheet:<SimpleSummary row={focus} record={costs.get(focus.offer)} required={required}/>}
        <DiscountHistory key={id+focus.offer} id={id} offer={focus.offer} at={data?.snapshot?.at}/>
      </>;
      return detailOffer?<FeeDialog title={name+' · '+focus.offer} locked={false} onClose={()=>setDetailOffer('')}>{detail}</FeeDialog>:<div className="product-analysis">{detail}</div>;
    })()}
    </>,tools)}
  </>;
}
