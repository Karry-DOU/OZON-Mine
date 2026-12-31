'use client';
import {useEffect,useState} from 'react';
import {MergeTabs} from './merge-tabs';
import {TableSkeleton} from './table-skeleton';
import {MasterTable} from './master-table';
import {columns,fields,type Change,type Fact,type Preview,type SheetRow,type Tab,type WindowData} from '../lib/lite-master';
import {matchShops,type ShopIssue} from '../lib/lite-shops';
import {importLite,exportLite} from '../lib/lite-files';
import {FeeReview} from './fee-review';
import {PeriodBreakdown} from './period-breakdown';
import './lite-ledger.css';

type Review=Preview&{rows:SheetRow[];replace:boolean};
type Draft={value:string;reason:string;reset:boolean};
const pageSize=40;
const show=(v:unknown)=>v==null?'—':typeof v==='number'?v.toLocaleString('zh-CN',{maximumFractionDigits:8}):String(v);
const endpoint=(s:string,e:string)=>'/api/lite-ledger?'+new URLSearchParams({start:s,end:e});
async function request<T>(path:string,body?:object):Promise<T>{
 const r=await fetch(path,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await r.json() as T&{error?:string};
 if(!r.ok)throw Error(data.error||'读取失败，请刷新');
 return data;
}
function ShopPreview({rows}:{rows:SheetRow[]}){
 const counts=new Map<string,number>();
 for(const r of rows)if(r.storeName){
  const label=r.storeName+' → '+r.cells[0];
  counts.set(label,(counts.get(label)??0)+1);
 }
 if(!counts.size)return null;
 return <section><h3>店铺名称与 ID</h3>
  <div className="lite-summary">{[...counts].map(([label,n])=><span key={label}>{label} · {n} 行</span>)}</div>
 </section>;
}
function Summary({totals:t}:{totals:WindowData['totals']}){
 return <div className="lite-summary">
  <span>订单金额 ₽ <b>{show(t.orderRows?t.sales:null)}</b>　{show(t.orderRows?t.units:null)} 件</span>
  <span>订单成本 ¥ <b>{show(t.orderRows&&!t.missing?t.costCny:null)}</b>{t.missing?'　缺成本 '+t.missing+' 行':''}</span>
  <span>费用净额 ₽ <b>{show(t.feeRows?t.fees:null)}</b>　待分类 {t.unmapped} 行</span>
  <span>代码命中 {t.byCode} 行　原名命中 {t.byName} 行　待确认 <b>{t.unmatched}</b> 行</span>
  <span>店铺级费用 ₽ <b>{show(t.feeRows?t.unassigned:null)}</b>　未拆分 {t.unresolved} 笔</span>
  <span>退货 {show(t.returnRows?t.returned:null)} 件　广告 ₽ {show(t.adRows?t.ads:null)}</span>
  <span>已修正 {t.adjusted} 项　待核对 {t.conflicts} 项</span>
 </div>;
}
function Breakdown({data}:{data:WindowData}){
 const store=(id:string)=>data.stores.find(s=>s.id===id)?.name??id;
 return <>
  <PeriodBreakdown key={JSON.stringify([data.revision,data.start,data.end])} data={data}/>
  <h3>商品分类</h3>
  <p>按订单日的商品档案计算。成本未填齐的组暂不展示成本合计。</p>
  <div className="lite-scroll"><table><thead><tr>{['店铺','一级分类','二级分类','件数','订单金额 ₽','成本 ¥','成本缺失行'].map(s=><th key={s}>{s}</th>)}</tr></thead>
  <tbody>{data.products.map((p,i)=><tr key={i}><td>{store(p.store)}</td><td>{p.category}</td><td>{p.sub}</td><td>{p.units}</td><td>{show(p.sales)}</td><td>{show(p.missing?null:p.cost)}</td><td>{p.missing}</td></tr>)}</tbody></table></div>
  <h3>费用分类</h3>
  <p>按计费日汇总有正负号的流水。店铺级费用已包含在生效净额内。未拆分流水另有 {data.totals.unresolved} 笔，暂不计入。</p>
  <div className="lite-scroll"><table><thead><tr>{['店铺','一级分类','二级分类','明细行数','原净额 ₽','生效净额 ₽','其中店铺级 ₽'].map(s=><th key={s}>{s}</th>)}</tr></thead>
  <tbody>{data.expenses.map((p,i)=><tr key={i}><td>{store(p.store)}</td><td>{p.category}</td><td>{p.sub}</td><td>{p.lines}</td><td>{show(p.original)}</td><td>{show(p.effective)}</td><td>{show(p.shopAmount)}</td></tr>)}</tbody></table></div>
 </>;
}
function Changes({items,history=false}:{items:Change[];history?:boolean}){
 return <div className="lite-scroll"><table><thead><tr><th>对象</th><th>原记录</th><th>新记录</th>{history&&<th>操作记录</th>}</tr></thead>
 <tbody>{items.map(({key,before,after},i)=>{
  const {tab,cells:c}=after;
  const fix=tab==='数据修正';
  const desc=fix?[c[0],c[1],c[2],c[3],c[4],c[5]]:tab==='费用映射'?[c[0]||c[6],c[5]]:c.slice(0,3);
  const changed=columns[tab].map((label,n)=>({label,n})).filter(({n})=>c[n]!==before?.cells[n]&&(before||c[n]!=null));
  return <tr key={key+i}><td>{tab}<br/>{desc.filter(Boolean).join(' / ')}</td>
   <td>{fix?'API '+show(c[6])+'，生效 '+show(c[7]):!before?'新增':changed.map(({label,n})=>label+' '+show(before.cells[n])).join('，')}</td>
   <td>{fix?c[8]+' '+show(c[8]==='恢复'?c[6]:c[9])+'，'+c[10]:changed.map(({label,n})=>label+' '+show(c[n])).join('，')}</td>
   {history&&<td>{after.by}<br/>{new Date(after.at).toLocaleString('zh-CN')}</td>}</tr>;
 })}</tbody></table></div>;
}

export function LiteLedger({start,end,published}:{start:string;end:string;published?:string}){
 const [source,setSource]=useState(published),[initial]=useState({start,end});
 const [data,setData]=useState<WindowData>(),[review,setReview]=useState<Review>();
 const [from,setFrom]=useState(start),[to,setTo]=useState(end);
 const [busy,lock]=useState(false),[message,note]=useState('');
 const [tab,choose]=useState<Tab>('产品参数'),[mode,view]=useState('精简母版');
 const [field,setField]=useState('订单单价'),[query,search]=useState(''),[store,scope]=useState(''),[status,filter]=useState('');
 const [page,turn]=useState(0),[draft,edit]=useState<Draft>({value:'',reason:'',reset:false});
 const [issues,setIssues]=useState<ShopIssue[]>([]);
 const [single,select]=useState<string>();
 const matches=(data?.facts??[]).filter(r=>(!store||r.cells[0]===store)&&(!field||field===r.cells[4])&&
  (!query.trim()||[r.cells[2],r.cells[3],r.label,r.cells[5],r.originalName].some(t=>String(t??'').includes(query.trim())))&&
  (!status||(status==='待核对'?r.locked||r.state==='平台变更':status==='已修正'?!!r.by:r.category==='待分类')));
 const active=matches.filter(f=>!f.locked&&(!single||single===f.key)&&(!draft.reset||f.by));
 const clear=()=>{turn(0);select(undefined);edit({value:'',reason:'',reset:false})};
 async function run(work:()=>Promise<void>){
  if(busy)return;
  lock(true);note('');
  try{await work()}catch(e){note(e instanceof Error?e.message:'操作未完成，请重新读取核对')}finally{lock(false)}
 }
 async function reload(s:string,e:string){
  setData(undefined);setReview(undefined);setIssues([]);clear();
   setData(await request<WindowData>(endpoint(s,e)));setSource(published);
 }
 useEffect(()=>{
   let mounted=true;
   async function init(){
     try{
       const result=await request<WindowData>(endpoint(initial.start,initial.end));
       if(mounted)setData(result);
     }catch(e){if(mounted)note(e instanceof Error?e.message:'读取母版失败')}
   }
   void init();
   return ()=>{mounted=false};
 },[initial]);
 async function send(rows:SheetRow[],digest?:string,replace=false){
  if(!data)return;
  const options={rows,replace,revision:data.revision,digest,action:digest?'apply':'preview'};
  const path=endpoint(data.start,data.end);
  if(!digest){
   const p=await request<Preview>(path,options);setReview({...p,rows,replace});
  }else{
   setReview(undefined);
   const result=await request<{count:number}>(path,options);
   window.dispatchEvent(new Event('ledger:changed'));
   await reload(data.start,data.end);
   note(replace?'已启用精简母版，回读核对 '+rows.length+' 行一致。旧母版已停用。':'已保存 '+result.count+' 项。重新打开云端报表即可查看最新结果。');
  }
 }
 async function upload(file:File,replace=false){
  if(!data)return;
  setIssues([]);
  const match=matchShops(await importLite(file,replace?'整本母版':tab),data.stores);
  if(match.issues.length){
   setIssues(match.issues);
   note('有 '+match.issues.length+' 行店铺待确认，本批未提交。请核对下表后重新选择文件。');
   return;
  }
  await send(match.rows,undefined,replace);
 }
 function preview(){
  if(!draft.reason.trim())throw Error('请填写本次操作原因');
  if(!draft.reset&&!draft.value.trim())throw Error('请填写修正值，零值请填 0');
  return send(active.map((r,i)=>({tab:'数据修正',line:i+1,cells:[...r.cells.slice(0,8),draft.reset?'恢复':'修正',draft.reset?null:Number(draft.value),draft.reason]})));
 }
 const stale=data&&(data.start!==from||data.end!==to);
 const change=(r:Fact,reset:boolean)=>{select(r.key);edit({value:'',reason:'',reset})};
 return <section className="dc-card lite-panel">
    <div className="dc-line"><h2>参数与修正</h2>
     {data&&<span className="dc-state">{data.standalone?'精简母版已启用':'待启用精简母版'}</span>}
    </div>
    {data&&source!==published&&<p role="status">云端日报已更新，请重新读取后核对。当前修改保留在本页。</p>}
    {(busy||message)&&<div role="status" data-warning={!!message}>{busy?'正在核对数据…':message}</div>}
    {!data&&!message&&!busy?<TableSkeleton columns={6} rows={5} label="正在读取母版与日报"/>:<fieldset disabled={busy}>
    {review?<section>
     <h3>{review.replace?'整本替换精简母版':'确认调整'} · {review.changes.length} 项变更</h3>
      {review.replace&&<>
       <p>产品参数 {review.rows.filter(r=>r.tab==='产品参数').length} 行，费用映射 {review.rows.filter(r=>r.tab==='费用映射').length} 行。确认后停用旧母版及旧报表入口，保留历史归档、API 流水和数据修正。未列入本次工作簿的参数和规则将移出当前母版。</p>
       {!!review.retired?.length&&<details><summary>将移出 {review.retired.length} 行，点击核对</summary>
        <ul>{review.retired.map(({tab,cells:c},i)=><li key={i}>{tab}　{(tab==='产品参数'?c.slice(0,3):[c[0]||c[6],c[5]]).join(' · ')}</li>)}</ul>
       </details>}
      </>}
     <p>当前查询期间的合计变化。母版规则按生效日期应用至全部相关期间，同一标识和日期会替换整行。</p>
     <b>保存前</b><Summary totals={review.before}/><b>保存后</b><Summary totals={review.after}/>
     <ShopPreview rows={review.rows}/>
     <Changes items={review.changes}/>
     <div className="lite-bar"><button onClick={()=>setReview(undefined)}>返回修改</button>
      <button className="ledger-action" onClick={()=>run(()=>send(review.rows,review.digest,review.replace))}>{review.replace?'确认整本替换':'确认保存 '+review.changes.length+' 项'}</button></div>
    </section>:<>
     <div className="lite-bar">
      <label>开始 <input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
      <label>结束 <input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
      <button onClick={()=>run(()=>reload(from,to))}>读取日报</button>
      {stale?'日期已改变，请重新读取':data?.coverage}
     </div>
     {data&&!stale&&<>
      <MergeTabs label="数据维护" items={[['精简母版','精简母版'],['费用待确认','费用待确认 · '+data.totals.unmatched],['明细','明细修正'],['分类汇总','分类汇总'],['修改历史','修改历史']]} active={mode}
        onSelect={t=>{view(t);clear();note('')}}/>
      {mode==='费用待确认'?<FeeReview data={data} run={run} send={send}/>:mode==='分类汇总'?<Breakdown data={data}/>:mode==='精简母版'?<>
       <details className="dc-replace"><summary>整本替换精简母版</summary>
         <p>同时读取产品参数和费用映射，按已绑定店铺名称匹配 ID。预览后确认替换，未列出的旧规则将移出。日报和纠偏记录保留。</p>
       <div className="lite-bar"><label>整本导入预览 <input type="file" accept=".xlsx" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(()=>upload(file,true))}}/></label></div>
       </details>
       <div className="lite-bar"><select aria-label="选择导入表" value={tab} onChange={e=>{choose(e.target.value as Tab);setIssues([]);note('')}}>{Object.keys(columns).map(t=><option key={t}>{t}</option>)}</select>
        <label>单表更新预览 <input type="file" accept=".xlsx" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(()=>upload(file))}}/></label>
        <button onClick={()=>run(()=>exportLite(data.master))}>导出当前母版</button>
       </div>
       <p>单表更新只修改文件中列出的记录。点击修订可逐行调整，保存前会显示变更预览。</p>
       {!!issues.length&&<section><h3>店铺待确认 · {issues.length} 行</h3>
        <div className="lite-scroll"><table><thead><tr><th>原表行</th><th>店铺名称</th><th>SKU</th><th>原因</th></tr></thead>
        <tbody>{issues.map(i=><tr key={i.line}><td>{i.line}</td><td>{i.name||'—'}</td><td>{i.sku}</td><td>{i.reason}</td></tr>)}</tbody></table></div>
       </section>}
       {tab==='费用映射'&&<p>新版按归属方式核算。费用代码优先，其次逐字匹配俄文原名。旧版空白归属只保留流水。可在「分类汇总」查看分摊结果。</p>}
       {tab==='数据修正'?<p>在「明细修正」筛选并导出，仅填写操作、修正值和原因。恢复时请将修正值留空。修正日期须在读取范围内。</p>:<>
         <MasterTable key={tab} tab={tab} rows={data.master.filter(r=>r.tab===tab)} onPreview={row=>run(()=>send([row]))}/>
       </>}
      </>:mode==='修改历史'?<>
       <p>最近 100 条修改，含所有日期。要恢复原值，请在明细中找到对应记录并选择「恢复」。</p>
       <Changes items={data.history} history/>
      </>:<>
       <p>订单日期按 UTC，退货按莫斯科时间。全部已同步店铺合计，筛选仅作用于下方明细。订单成本按业务日期取三项单件成本。广告花费单列，避免重复计费。</p>
       <Summary totals={data.totals}/>
       <div className="lite-bar">
        <select aria-label="店铺" value={store} onChange={e=>{scope(e.target.value);clear()}}><option value="">全部店铺</option>{data.stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select aria-label="修正字段" value={field} onChange={e=>{setField(e.target.value);clear()}}><option value="">全部字段</option>{fields.map(f=><option key={f}>{f}</option>)}</select>
        <select aria-label="记录状态" value={status} onChange={e=>{filter(e.target.value);clear()}}><option value="">全部状态</option>{['已修正','待核对','待分类'].map(s=><option key={s}>{s}</option>)}</select>
        <input aria-label="搜索明细" placeholder="编号、SKU、品名或费用" value={query} onChange={e=>{search(e.target.value);clear()}}/>
        <button disabled={!matches.some(f=>!f.locked)} onClick={()=>run(()=>exportLite([],matches))}>导出可修正明细</button>
       </div>
       <div className="lite-bar lite-edit">
        {single?<button onClick={clear}>取消单条选择</button>:<b>筛选结果共 {matches.length} 项</b>}
        <select aria-label="操作" value={draft.reset?'恢复':'修正'} onChange={e=>edit({...draft,reset:e.target.value==='恢复'})}><option>修正</option><option>恢复</option></select>
        {!draft.reset&&<input type="number" step="any" aria-label="修正值" placeholder="新值（金额用 RUB）" value={draft.value} onChange={e=>edit({...draft,value:e.target.value})}/>}
        <input aria-label="原因" placeholder="修正或恢复原因" value={draft.reason} onChange={e=>edit({...draft,reason:e.target.value})}/>
        <button className="ledger-action" disabled={(!single&&!field)||!active.length} onClick={()=>run(preview)}>预览{single?'单条':'全部筛选'} {active.length} 项</button>
       </div>
       {single&&<p>已选　{active[0]?.cells.slice(0,6).filter(Boolean).join(' / ')||'未找到可恢复的记录'}</p>}
       <div className="lite-scroll"><table><thead><tr>{['店铺 / 日期','业务编号 / SKU','字段 / 费用代码','名称与归属','API 原值','生效值','状态','操作'].map(c=><th key={c}>{c}</th>)}</tr></thead>
       <tbody>{matches.slice(page*pageSize,(page+1)*pageSize).map((r,i)=><tr key={r.key+i} data-current={r.key===single}>
        <td>{r.cells[0]}<br/>{r.cells[1]}</td><td>{r.cells[2]}<br/>{r.cells[3]}</td><td>{r.cells[4]} {r.cells[5]}</td><td>{r.label}<br/>{r.category}{r.via&&<><br/><small>{r.via}</small><div className="fee-raw">{r.originalName}</div></>}</td>
        <td>{show(r.cells[6])}</td><td data-warning={!!r.by}>{show(r.cells[7])}</td><td title={r.by+' '+r.at}>{r.state}</td>
        <td>{!r.locked&&<><button onClick={()=>change(r,false)}>修改</button>{r.by&&<button onClick={()=>change(r,true)}>恢复</button>}</>}</td>
       </tr>)}</tbody></table></div>
       <div className="lite-bar"><button disabled={!page} onClick={()=>turn(page-1)}>上一页</button>
        {page+1} / {Math.max(1,Math.ceil(matches.length/pageSize))}<button disabled={(page+1)*pageSize>=matches.length} onClick={()=>turn(page+1)}>下一页</button>
        {!matches.length?'暂无匹配明细。请核对日期、筛选和同步范围。':'同一编号出现重复或缺少原始字段时，暂停该项纠偏。'}</div>
      </>}
     </>}
    </>}
    </fieldset>}
 </section>;
}
