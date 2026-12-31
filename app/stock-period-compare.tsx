'use client';

import {Fragment,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {ChevronRight,Info,RefreshCw} from 'lucide-react';
import {PanelSkeleton,TableSkeleton} from './table-skeleton';
import {MergeTabs} from './merge-tabs';
import {metricKeys,type CategoryStock,type Metric,type SkuStock,type StockComparison,type StockPeriod} from '../lib/stock-weekly-snapshot';
import './stock-period-compare.css';

const ranges=[['4','近 4 周'],['8','近 8 周'],['all','全部']];
const titles:Record<Metric,string>={
  available:'在库件数',transit:'在途件数',requested:'申请中件数',totalValue:'总货值',
  availableValue:'在库货值',transitValue:'在途货值',requestedValue:'申请中货值'
};
const money=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const units=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0});
const stamp=new Intl.DateTimeFormat('zh-CN',{timeZone:'Europe/Moscow',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const isMoney=(m:Metric)=>m.endsWith('Value');
const format=(v:number|null,m:Metric)=>v===null?'—':(isMoney(m)?money:units).format(v);
const short=(d:string)=>d.slice(5).replace('-','.');
const span=(p:StockPeriod)=>short(p.weekStart)+' – '+short(p.weekEnd);
const catKey=(id:string|null)=>id??'uncategorized';
const skuKey=(s:SkuStock)=>JSON.stringify([s.storeId,s.sku]);
const weekTitle=(p:StockPeriod)=>p.live?'本周实时 · 未冻结':p.weekStart.slice(0,4)+' / '+span(p);

function Delta({value,metric}:{value:number|null;metric:Metric}){
  if(value===null)return <span className="sp-delta" title="缺少可比的上周数据">—</span>;
  return <span className="sp-delta" data-sign={Math.sign(value)}>{value>0?'+':''}{format(value,metric)}</span>;
}
function Capture({p}:{p:StockPeriod}){
  const time=p.capturedAt?stamp.format(new Date(p.capturedAt)):null;
  return <div className="sp-time">
    {p.captures.length>1?<details>
      <summary>{p.captures.length} 店 · 最晚 {time}</summary>
      {p.captures.map(c=><div key={c.storeId}>{c.storeName} · {stamp.format(new Date(c.capturedAt))}</div>)}
    </details>:time||'暂无有效采集'}
    {p.missingStores.length>0&&<span className="sp-warning">缺 {p.missingStores.join('、')} 店铺</span>}
    {p.missingCostSkus>0&&<span className="sp-warning">含 {p.missingCostSkus} 个待补成本 SKU</span>}
    {p.incompleteItems>0&&<span className="sp-warning">{p.incompleteItems} 个 SKU 数量不全</span>}
    {p.captures.some(c=>c.stale)&&<span className="sp-warning">非今日采集 · {p.captures.filter(c=>c.stale).map(c=>c.storeName).join('、')}</span>}
  </div>;
}

function useLatestColumn(ref:{current:HTMLDivElement|null},periods:StockPeriod[]){
  useLayoutEffect(()=>{
    const node=ref.current;
    if(!node)return;
    const align=()=>node.scrollTo({left:node.scrollWidth,behavior:'instant'});
    align();
    const observer=new ResizeObserver(align);
    observer.observe(node);
    return ()=>observer.disconnect();
  },[ref,periods]);
}

function Trend({periods}:{periods:StockPeriod[]}){
  const [metric,select]=useState<Metric>('available');
  const top=Math.max(1,...periods.map(p=>p[metric]??0));
  const ref=useRef<HTMLDivElement>(null);
  useLatestColumn(ref,periods);
  return <section className="sp-block sp-chart">
    <div className="sp-row"><h3>库存趋势 <small>{isMoney(metric)?'CNY':'件'}</small></h3>
      <select aria-label="趋势指标" value={metric} onChange={e=>select(e.target.value as Metric)}>
        {metricKeys.map(m=><option key={m} value={m}>{titles[m]}</option>)}
      </select>
    </div>
    <div className="sp-plot" ref={ref} tabIndex={0} role="group" aria-label={titles[metric]+'趋势'}>
      {periods.map(p=>{
        const n=p[metric];
        return <div key={p.weekStart} className="sp-bar" data-live={p.live} title={weekTitle(p)+' · '+format(n,metric)}>
          <div className="sp-track">
            <strong>{format(n,metric)}</strong>
            {n!==null?<i style={{height:n/top*78+'%'}}/>:<span>资料不全</span>}
          </div>
          <span>{p.live?'本周实时':span(p)}</span>
        </div>;
      })}
    </div>
  </section>;
}

function Matrix({periods,title,details=false,children}:{periods:StockPeriod[];title:string;details?:boolean;children:ReactNode}){
  const ref=useRef<HTMLDivElement>(null);
  useLatestColumn(ref,periods);
  return <div className="wb-table-scroll sp-scroll" ref={ref} tabIndex={0} role="region" aria-label={title}>
    <table className="wb-table wb-freeze-1" aria-label={title} style={{minWidth:'calc(var(--wb-id-col) + '+periods.length+' * var(--sp-column, '+(details?200:192)+'px))'}}>
      <thead><tr>
        <th scope="col">{details?'分类 / 货号':'业务周'}<span>{details?'店铺与 SKU':'采集时间 · 莫斯科'}</span></th>
        {periods.map(p=><th key={p.weekStart} scope="col" className="num" data-live={p.live}>
          {weekTitle(p)}{p.live&&<span>{span(p)}</span>}
          {(!details||p.missingStores.length>0||p.missingCostSkus>0||p.incompleteItems>0)&&<Capture p={p}/>}
        </th>)}
      </tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>;
}

function Totals({periods}:{periods:StockPeriod[]}){
  return <section className="sp-block">
    <div className="sp-row"><h3>统计数据</h3><span>下行为较上周增减 · 实时列与上周比较</span></div>
    <Matrix periods={periods} title="库存指标周对比">
      {metricKeys.map(m=><tr key={m} className={m==='totalValue'?'sp-total':''}>
        <td>{titles[m]} <span className="sp-unit">{isMoney(m)?'CNY':'件'}</span></td>
        {periods.map(p=><td className="num" data-live={p.live} key={p.weekStart}>
          <b>{format(p[m],m)}</b><small><Delta value={p.delta[m]} metric={m}/></small>
        </td>)}
      </tr>)}
    </Matrix>
  </section>;
}

function CategoryCell({row,live}:{row?:CategoryStock|SkuStock;live:boolean}){
  if(!row)return <td className="num" data-live={live}>—</td>;
  const fields:Metric[]=['available','transit','requested','totalValue'];
  return <td className="num" data-live={live}>
    {fields.map(m=><div className="sp-pair" key={m}><span>{format(row[m],m)}</span><Delta value={row.delta[m]} metric={m}/></div>)}
    {'share' in row?<div className="sp-share">{row.share===null?'—':(row.share*100).toFixed(1)+'%'}
      {row.missingCostSkus>0&&<span className="sp-warning">缺成本 {row.missingCostSkus}</span>}</div>:
      <div className="sp-share">{row.unitCost===null?<span className="sp-warning">待补成本</span>:'¥ '+money.format(row.unitCost)}</div>}
  </td>;
}
function CategoryBreakdown({periods}:{periods:StockPeriod[]}){
  const [open,expand]=useState<string>();
  const groups=new Map<string,string>();
  const matrix=periods.map(p=>new Map(p.categories.map(c=>{
    const id=catKey(c.id);groups.set(id,c.name);return [id,c] as const;
  })));
  return <section className="sp-block">
    <div className="sp-row"><h3>分类数据 <small>{groups.size} 类</small></h3><span>展开查看 SKU · 每列右侧为周增减</span></div>
    {groups.size===0?<p className="sp-empty">当前范围暂无可用的 SKU 明细</p>:
      <Matrix periods={periods} title="按分类及 SKU 对比库存" details>
        {[...groups].sort((a,b)=>a[1].localeCompare(b[1],'zh-CN')).map(([id,name])=>{
          const expanded=id===open;
          const products=new Map<string,SkuStock>();
          const cells=matrix.map(col=>col.get(id));
          const byPeriod=expanded?cells.map(c=>new Map(c?.items.map(s=>{
            products.set(skuKey(s),s);return [skuKey(s),s] as const;
          }))):[];
          return <Fragment key={id}>
            <tr className="sp-cat"><td>
              <button type="button" aria-expanded={expanded} onClick={()=>expand(expanded?undefined:id)}>
                <ChevronRight size={15} aria-hidden="true"/>{name}
              </button>
              <div className="sp-labels">在库<br/>在途<br/>申请中<br/>总货值 · CNY<br/>货值占比</div>
            </td>{cells.map((c,i)=><CategoryCell key={periods[i].weekStart} row={c} live={periods[i].live}/>)}</tr>
            {expanded&&[...products].map(([key,s])=><tr key={key} className="sp-sku">
              <td><strong>{s.offer}</strong><small>{s.storeName} · {s.sku}</small>
                <div className="sp-labels">在库<br/>在途<br/>申请中<br/>总货值 · CNY<br/>单位成本 · CNY</div></td>
              {byPeriod.map((col,i)=><CategoryCell key={periods[i].weekStart} row={col.get(key)} live={periods[i].live}/>)}
            </tr>)}
          </Fragment>;
        })}
      </Matrix>}
    <p className="sp-foot">货值占比以当周所选店铺全部分类的总货值为分母。各店独立匹配 SKU，分类使用当前商品档案。</p>
  </section>;
}

export function StockPeriodCompare({version,initialStore=''}:{version?:string;initialStore?:string}){
  const [store,chooseStore]=useState(initialStore),[category,chooseCategory]=useState(''),[weeks,setWeeks]=useState('4');
  // The merged dashboard otherwise forces daylight on every report.
  useLayoutEffect(()=>{
    const root=document.documentElement,previous=root.dataset.theme;
    try{
      if(localStorage.getItem('kroom:theme')==='dark')root.dataset.theme='dark';
    }catch{/* Keep the current theme if storage is disabled. */}
    return ()=>{root.dataset.theme=previous||'light'};
  },[]);
  const [attempt,retry]=useState(0);
  const query=new URLSearchParams({storeId:store,categoryId:category,weeks}).toString();
  const key=JSON.stringify([query,version,attempt]);
  const [result,setResult]=useState<{key:string;data?:StockComparison;error?:string}>();
  const data=result?.key===key?result.data:undefined;
  const error=result?.key===key?result.error:undefined;
  const loading=!data&&!error;
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      try{
        const r=await fetch('/api/stock-snapshots?'+query,{signal:controller.signal,cache:'no-store'});
        const body=await r.json() as StockComparison&{error?:string};
        if(!r.ok)throw Error(body.error||'读取库存失败');
        if(!controller.signal.aborted)setResult({key,data:body});
      }catch(e){
        if(!controller.signal.aborted)setResult({key,error:e instanceof Error?e.message:'读取库存失败'});
      }
    }
    void load();return ()=>controller.abort();
  },[key,query]);
  const periods=data?.periods??[];
  const cold=data&&!periods.some(p=>!p.live&&p.captures.length);
  return <div className="sp-page">
    <div className="sp-heading">
      <div><h2>库存周期对比</h2>
        <p>按莫斯科时间，每周一当天最早一次有效 API 库存自动冻结，归入上一业务周</p></div>
      <button type="button" className="sp-reload" disabled={loading} onClick={()=>retry(n=>n+1)}>
        <RefreshCw size={14}/>重新读取
      </button>
    </div>
    <div className="sp-filters">
      <label>店铺<select value={store} onChange={e=>{chooseStore(e.target.value);chooseCategory('')}}>
        <option value="">全部启用店铺</option>
        {result?.data?.stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        {store&&!result?.data?.stores.some(s=>s.id===store)&&<option value={store}>已选店铺</option>}
      </select></label>
      <label>SKU 分类<select value={category} onChange={e=>chooseCategory(e.target.value)}>
        <option value="">全部分类</option>
        {result?.data?.categories.map(c=><option key={catKey(c.id)} value={catKey(c.id)}>{c.name}</option>)}
        {category&&!result?.data?.categories.some(c=>catKey(c.id)===category)&&<option value={category}>所选分类暂无数据</option>}
      </select></label>
      <MergeTabs label="对比周数" items={ranges} active={weeks} onSelect={setWeeks}/>
    </div>
    {error&&<div className="sp-note" role="alert">{error}<button type="button" onClick={()=>retry(n=>n+1)}>重试</button></div>}
    {loading&&<><PanelSkeleton lines={4} label="正在读取各店快照"/><TableSkeleton columns={6} rows={7} label="正在汇总库存及货值"/></>}
    {data&&<>
      {cold&&<div className="sp-note" role="status"><Info size={16}/>等待下周一莫斯科时间 00:00 后首次 API 同步自动冻结第一周快照</div>}
      {!data.stores.length?<p className="sp-empty">暂无启用的店铺</p>:<>
        <Trend periods={periods}/>
        <p className="sp-method">总货值为在库、在途和申请中货值之和。按店铺和 SKU 匹配 CNY 成本，精简母版按周末或实时当日取生效版本。缺店不合计，缺成本或数量时相关指标显示「—」，不跨缺失周计算增减。</p>
        <Totals periods={periods}/>
        <CategoryBreakdown periods={periods}/>
      </>}
    </>}
  </div>;
}
