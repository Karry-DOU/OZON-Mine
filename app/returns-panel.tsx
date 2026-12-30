'use client';
import {tableValue} from './table-value';
import {TableSkeleton} from './table-skeleton';
import type {ScopeMatch} from '../lib/inventory-types';
import {IssueFold} from "./issue-fold";
import {SyncButton} from './sync-button';
import {ReturnBreakdown} from './reason-breakdown';
import {FilterSelect} from './filter-select';
import {FilterDate} from './filter-date';
import {SkuCategoryFilter, useSkuCategories} from './sku-category-context';

import {useEffect,useMemo,useRef,useState} from 'react';
import {fullReport, reportBody, shippedUnits,type ReportKind,type ReportRow,type ReportPage} from '../lib/returns';
import {chineseStatus,emptyFilters,reportFacets,needsTranslation,rawStatus,returnType,returnReason,translateText,type Filters} from '../lib/returns-display';
import {translateRemaining} from '../lib/return-translation';

type Store = {id:string; name:string; enabled:boolean};
type Result = {rows:ReportRow[]|null; error:string; pages:number; excluded:string[]};
const emptyResult=():Result=>({rows:null,error:'',pages:0,excluded:[]});
function dateAgo(days:number) {
  return new Date(Date.now()+3*3600000-days*86400000).toISOString().slice(0,10);
}
type CachedReport={rows:ReportRow[];pages:number;at:number};
type ReportCache=Map<string,CachedReport>;
export function ReturnsPanel({stores,cache,matches}:{matches?:ScopeMatch;stores:Store[];cache:ReportCache}) {
  const enabled=stores.filter(s=>s.enabled);
  const [choice,choose]=useState('');
  const selection=enabled.filter(s=>!choice||s.id===choice);
  const [from,setFrom]=useState(()=>dateAgo(29)),[to,setTo]=useState(()=>dateAgo(0));
  const scope=JSON.stringify([selection.map(s=>s.id),from,to]);
  const [requested,refresh]=useState({scope:'',revision:0});
  const revision=requested.scope===scope?requested.revision:0;
  if(requested.scope&&requested.scope!==scope)refresh({scope:'',revision:0});
  const [reportState,setReportState]=useState({key:'',count:0,ok:false});
  const reportKey=JSON.stringify([selection.map(s=>[s.id,s.name]),from,to,revision]);
  const loaded=reportState.key===reportKey?reportState.count:0;
  let invalid='';
  try {reportBody('removals',from,to,'');}catch(e){invalid=(e as Error).message;}
  if(!enabled.length)return <p className="notice neutral">请先启用一家店铺。</p>;
  function resetScope(){choose('');setFrom(dateAgo(29));setTo(dateAgo(0));}
  return <div className="returns-page"><div className="filterbar work-filter-surface">
    <label>店铺<FilterSelect aria-label="退货店铺" value={choice} onValueChange={nextValue=>choose(nextValue)}><option value="">全部店铺</option>{enabled.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</FilterSelect></label>
    <label>从<FilterDate label="起始日期" value={from} onValueChange={nextValue=>setFrom(nextValue)}/></label>
    <label>至<FilterDate label="结束日期" value={to} onValueChange={nextValue=>setTo(nextValue)}/></label>
    <SyncButton className="button" disabled={!!invalid||!!revision&&loaded<2} running={!!revision&&!invalid&&loaded<2} progress={loaded?loaded/2:undefined} success={loaded===2&&reportState.ok} busyLabel="读取中" onClick={()=>refresh(r=>({scope,revision:r.revision+1}))}>同步退货</SyncButton>
  </div>{invalid?<p role="alert" className="notice error">{invalid} <button onClick={resetScope}>清空筛选</button></p>:
    <Report matches={matches} cache={cache} manual={!!revision} key={reportKey} reportKey={reportKey} onReport={setReportState} stores={selection} from={from} to={to} resetScope={choice||from!==dateAgo(29)||to!==dateAgo(0)?resetScope:undefined}/>}</div>;
}
function useReport(kind:ReportKind,stores:Store[],from:string,to:string,cache:ReportCache,manual:boolean) {
  const [result,setResult]=useState<Result>(emptyResult);
  const list=JSON.stringify(stores.map(s=>({id:s.id,name:s.name})));
  useEffect(()=>{
    const controller=new AbortController();
    let pages=0;
    const group=JSON.parse(list) as Store[];
    const errors:string[]=[];
    const excluded:string[]=[];
    async function readStores(){
      const combined:ReportRow[]=[];
      for(const store of group){
        if(controller.signal.aborted)break;
        const cacheKey=JSON.stringify([kind,store.id,from,to]);
        const previous=cache.get(cacheKey);
        if(!manual){
          if(previous){combined.push(...previous.rows);pages+=previous.pages;}
          else errors.push(store.name+' · 暂无缓存');
          continue;
        }
        const before=pages;
        try{
          const rows=await fullReport(kind,async cursor=>{
            const params=new URLSearchParams({store:store.id,from,to,kind,cursor});
            const r=await fetch('/api/returns?'+params,{signal:controller.signal,cache:'no-store'});
            if(!r.ok){
              const error=await r.json() as {error?:string};
              throw new Error(error.error||'读取报表失败');
            }
            const page=await r.json() as ReportPage;
            if(!controller.signal.aborted)setResult({rows:null,error:'',pages:++pages,excluded:[]});
            return page;
          });
          if(controller.signal.aborted)return;
          const saved=rows.map(row=>({...row,storeId:store.id,storeName:store.name}));
          cache.set(cacheKey,{rows:saved,pages:pages-before,at:Date.now()});
          if(cache.size>60)cache.delete(cache.keys().next().value!);
          combined.push(...saved);
        }catch(e){
          const message=(e as Error).message;
          if(group.length>1 && /HTTP (401|403)\b/.test(message))excluded.push(store.name);
          else {
            if(previous)combined.push(...previous.rows);
            errors.push(store.name+' · '+message+(previous?' · 保留 '+new Date(previous.at).toLocaleString('zh-CN')+' 的数据':''));
          }
        }
      }
      if(excluded.length===group.length)errors.push('当前范围内没有可读取此报表的店铺');
      if(!controller.signal.aborted)setResult({rows:combined,error:errors.join('；'),pages,excluded});
    }
    void readStores();
    return ()=>controller.abort();
  },[kind,list,from,to,cache,manual]);
  return result;
}
function Report({matches,cache,manual,stores,from,to,resetScope,reportKey,onReport}:{matches?:ScopeMatch;cache:ReportCache;manual:boolean;stores:Store[];from:string;to:string;resetScope?:()=>void;reportKey:string;onReport:(v:{key:string;count:number;ok:boolean})=>void}) {
  const returns=useReport('returns',stores,from,to,cache,manual);
  const removals=useReport('removals',stores,from,to,cache,manual);
  const loaded=Number(!!returns.rows)+Number(!!removals.rows);
  const ok=!returns.error&&!removals.error&&!returns.excluded.length&&!removals.excluded.length;
  useEffect(()=>{onReport({key:reportKey,count:loaded,ok});},[onReport,reportKey,loaded,ok]);
  const categories=useSkuCategories();
  const [category,setCategory]=useState('');
  const [filters,setFilters]=useState(emptyFilters),[tab,setTab]=useState<ReportKind>('returns');
  const [page,setPage]=useState(0),[exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
  const all=useMemo(()=>[...(returns.rows??[]),...(removals.rows??[])],[returns.rows,removals.rows]);
  const words=useMemo(()=>[...new Set(all.flatMap(r=>[rawStatus(r),r.boxStatus,r.stock,r.delivery,r.reason,r.customerNote]).filter(needsTranslation))], [all]);
  const [translations,setTranslations]=useState(new Map<string,string>());
  const translationCache=useRef(new Map<string,string>()),[downloadModel,setDownloadModel]=useState(0),[translating,setTranslating]=useState(false),[translationError,setTranslationError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    const todo=words.filter(w=>!translationCache.current.has(w));
    queueMicrotask(()=>{if(!controller.signal.aborted){setTranslationError('');setTranslating(!!todo.length)}});
    let allowDownload=downloadModel>0;
    try{allowDownload ||= localStorage.getItem('k-room:returns-local-translation')==='enabled';}catch{}
    translateRemaining(todo,allowDownload,controller.signal,(raw,value)=>{
      translationCache.current.set(raw,value);
    }).catch(e=>{if(!controller.signal.aborted)setTranslationError(e.message);}).finally(()=>{
      if(!controller.signal.aborted){setTranslations(new Map(translationCache.current));setTranslating(false);}
    });
    return ()=>controller.abort();
  },[words,downloadModel]);
  const remaining=words.filter(w=>!translations.has(w)).length;
  const {returned,removed}=useMemo(()=>{
    const inScope=(row:ReportRow)=>(!matches||matches(row))&&categories.matches(category,row.storeId,row.offer,row.sku);
    return {
      returned:reportFacets((returns.rows??[]).filter(inScope),filters,false,translations),
      removed:reportFacets((removals.rows??[]).filter(inScope),filters,true,translations)
    };
  },[returns.rows,removals.rows,filters,translations,categories,category,matches]);
  const active=tab==='returns'?returned:removed;
  const current=tab==='returns'?returns:removals;
  // Each report settles independently. A pending tab must not clear the other tab's filters.
  const tags=returned.selected;
  const staleReturn=returns.rows&&(tags.type!==filters.type||tags.status!==filters.status||tags.reason!==filters.reason);
  const staleRemoval=removals.rows&&removed.selected.status!==filters.removalStatus;
  if(staleReturn||staleRemoval){
    setFilters({...filters,...(staleReturn?tags:{}),...(staleRemoval?{removalStatus:removed.selected.status}:{})});
  }
  function update(field:keyof Filters,value:string){
    setFilters(previous=>({...previous,[field]:value}));setPage(0);
  }
  const views=useMemo(()=>({
    returns:returned.rows.map(item=>item.row),removals:removed.rows.map(item=>item.row)
  }),[returned,removed]);
  const requiresTranslation=useMemo(()=>[...views.returns,...views.removals].some(row=>
    [chineseStatus(row,translations),row.boxStatus,row.stock,row.delivery,row.reason,row.customerNote]
      .some(text=>needsTranslation(text)&&!translations.has(text))),[views,translations]);
  const rows=views[tab],last=Math.max(0,Math.ceil(rows.length/40)-1),index=Math.min(page,last);
  const coverage=[['退货列表',returns],['移出及处置明细',removals]] as const;
  const exclusions=coverage.filter(([,r])=>r.excluded.length).map(([label,r])=>label+' · 接口未授权的店铺：'+r.excluded.join('、'));
  async function download(){
    setExporting(true);setExportError('');
    try{
      const {returnsWorkbook}=await import('../lib/returns-excel');
      const buffer=await returnsWorkbook(views.returns,views.removals,translations,exclusions.join('\n'),r=>categories.label(r.storeId,r.offer,r.sku));
      const url=URL.createObjectURL(new Blob([new Uint8Array(buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const a=document.createElement('a');a.href=url;a.download=(stores.length===1?stores[0].name:'全部店铺')+'-退货情况-'+from+'_'+to+'.xlsx';
      a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){setExportError((e as Error).message);}finally{setExporting(false);}
  }
  return <section className="panel"><div className="panel-head"><div>
    <h2>实际运出件数　{removals.rows&&!removals.error?shippedUnits(views.removals).toLocaleString('zh-CN')+' 件':'—'}</h2>
    <details className="operation-details"><summary>统计口径</summary><p>莫斯科时间 · 移出按申请日，退货按物流退货日</p></details>
  </div><button className="button primary" disabled={!returns.rows||!removals.rows||!!returns.error||!!removals.error||requiresTranslation||translating||exporting} onClick={download}>{exporting?'正在导出…':requiresTranslation?'翻译完成后可导出':'导出 Excel（两张表）'}</button></div>
  <div className="table-controls work-filter-surface returns-filters">
    <SkuCategoryFilter value={category} onChange={value=>{setCategory(value);setPage(0);}}/>
    <input aria-label="搜索退货或移出明细" placeholder="单号、货号、SKU 或关键词" value={filters.search} onChange={e=>update('search',e.target.value)}/>
    {([['barcode','退货条形码'],['box','箱号'],['note','客户备注关键词']] as const).map(([field,label])=>
      <input key={field} type="search" aria-label={label} placeholder={label} value={filters[field]} onChange={e=>update(field,e.target.value)}/>)}
    {(tab==='returns'?([['type','退货类型'],['status','退货状态'],['reason','退货原因']] as const):
      ([['status','移出状态']] as const)).map(([field,label])=>
      <label key={field}>{label}
        <FilterSelect aria-label={label} value={active.selected[field]}
          onValueChange={value=>update(tab==='removals'?'removalStatus':field,value)}>
          <option value="">全部 ({active.choices[field].reduce((sum,[,count])=>sum+count,0)})</option>
          {active.choices[field].map(([value,count])=><option key={value} value={value}>{value} ({count})</option>)}
        </FilterSelect>
      </label>)}
    <label>移出归类 <FilterSelect value={filters.category} onValueChange={nextValue=>{update('category',nextValue);setTab('removals');}}>
    <option value="">全部</option>{['已运出','待处理','已销毁','待核实'].map(s=><option key={s}>{s}</option>)}</FilterSelect></label>
    <button className="button" disabled={!resetScope&&!category&&!Object.values(filters).some(Boolean)}
      onClick={()=>{setCategory('');setFilters(emptyFilters);setPage(0);resetScope?.();}}>重置筛选</button>
  </div>
  {remaining>0&&<div className="notice neutral" role="status">{translationError||(translating?'正在准备本地翻译…':remaining+' 项文本待翻译，目前显示原文。首次启用备用翻译引擎需下载数百 MB 的本地语言模型。')}
    {!translating&&<button className="button" onClick={()=>{
      try{localStorage.setItem('k-room:returns-local-translation','enabled');}catch{}
      setDownloadModel(n=>n+1);
    }}>翻译为中文</button>}</div>}
  {!manual&&<p className="notice neutral">缓存数据 · 同步退货可更新</p>}
  {([['退货列表',returns],['移出及处置明细',removals]] as const).map(([label,result])=>!manual||result.rows&&!result.error?null:result.error?<IssueFold dataIssue key={label} label={label+"异常"}>{result.error}</IssueFold>:result.pages>0?<p key={label} role="status" className="notice neutral">{label} · 已读取 {result.pages} 页</p>:null)}
  {exclusions.length>0&&<IssueFold dataIssue label="部分店铺未计入">{exclusions.map(message=><p key={message}>{message}</p>)}</IssueFold>}
  {exportError&&<p role="alert" className="notice error">{exportError}</p>}
  <div className="table-controls">{(['returns','removals'] as const).map(kind=><button key={kind} className={'button'+(kind===tab?' primary':'')} aria-pressed={kind===tab} onClick={()=>{setTab(kind);setPage(0);}}>
    {kind==='returns'?'退货列表':'移出及处置明细'}　{(kind==='returns'?returns:removals).rows?views[kind].length:'—'}</button>)}</div>
  {tab==='returns'&&returns.rows&&(!returns.error||returns.rows.length>0)&&
    <ReturnBreakdown records={returned.breakdown} partial={!!returns.error||!!returns.excluded.length}
      selection={tags.reason} onSelect={s=>update('reason',s)}/>}
  {!current.rows&&!current.error&&<TableSkeleton columns={tab==='returns'?14:9} rows={8} label={tab==='returns'?'正在读取退货列表':'正在读取移出及处置明细'}/>}
  {current.rows&&<><div className="table-scroll wb-table-scroll"><table className="returns-table wb-table wb-freeze-1"><thead><tr>
    {['所属店铺','业务单号','货号 / Ozon SKU','分类','商品数量','业务时间',...(tab==='returns'?['退货类型','退货状态','发货单号','退货条形码','箱号','具体退货原因','客户备注']:['移出状态','箱号 / 箱状态']),'归类状态'].map(h=><th key={h} className={h==='商品数量'||h==='业务时间'?'num':undefined}>{h}</th>)}
  </tr></thead><tbody>{rows.slice(index*40,index*40+40).map((r,i)=><tr key={i}>
    <td>{r.storeName}</td><td>{tableValue(r.number)}</td><td>{tableValue(r.offer)}<small>{tableValue(r.sku)}</small></td><td>{categories.label(r.storeId,r.offer,r.sku)}</td><td className="num">{tableValue(r.quantity)}</td>
    <td className="num">{tableValue(r.time)}</td>
    {tab==='returns'&&<td title={r.returnType}>{returnType(r.returnType)}</td>}
    <td title={r.original}>{chineseStatus(r,translations)}</td>
    {tab==='returns'?<><td>{tableValue(r.posting)}</td><td>{r.returnBarcode||'未提供'}</td><td>{r.box||'未提供'}</td>
      <td title={r.reason||r.rawReason}>{returnReason(r.reason,translations)}</td><td title={r.customerNote}>{tableValue(translateText(r.customerNote,translations))}</td></>:
      <td>{r.box||'未提供'}<small title={r.boxStatus}>{tableValue(translateText(r.boxStatus,translations))}</small></td>}
    <td>{r.category}{r.review&&<small>{r.review}</small>}</td></tr>)}</tbody></table></div>
    {!rows.length&&<p className="ads-empty">当前筛选下没有记录</p>}
    <div className="table-foot"><span>共 {rows.length} 条</span><div><button disabled={!index} onClick={()=>setPage(index-1)}>上一页</button><span>{index+1} / {last+1}</span><button disabled={index>=last} onClick={()=>setPage(index+1)}>下一页</button></div></div></>}
  </section>;
}
