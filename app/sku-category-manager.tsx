'use client';
import type {ScopeMatch} from '../lib/inventory-types';

import {CostEditor,type CostLine} from './cost-editor';
import {CostImport} from './cost-import';
import {costKey,indexCosts,offerSkus,type CostSource} from '../lib/sku-costs';
import {FilterSelect} from './filter-select';
import {useEffect,useMemo,useRef,useState,type CSSProperties,type FormEvent} from 'react';
import {Search,Tags,Plus} from 'lucide-react';
import {FeeDialog} from './price-fees';
import {CategoryRequestError,SkuCategoryFilter,UNCATEGORIZED,useSkuCategories} from './sku-category-context';
import {skuCategoryProductKey,type SkuCategory,type SkuCategoryProduct} from '../lib/sku-categories';

type Dialog=
  |{kind:'taxonomy'}
  |{kind:'create'}
  |{kind:'rename';category:SkuCategory}
  |{kind:'delete';category:SkuCategory;revision:number}
  |{kind:'assign';items:SkuCategoryProduct[]};
const pageSize=50;
const productKey=(p:SkuCategoryProduct)=>skuCategoryProductKey(p.storeId,p.clientId,p.sku);
const format=(n:number)=>n.toLocaleString('zh-CN');

const cny=(value:number|null|undefined)=>value==null?'—':value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
async function readCosts(signal:AbortSignal){
  const res=await fetch('/api/sku-costs',{cache:'no-store',signal});
  const json=await res.json() as CostSource[] & {error?:string};
  if(!res.ok)throw Error(json.error||'成本读取失败');
  return json;
}
export function SkuCategoryManager({initialStore='',onPick,matches}:{matches?:ScopeMatch;initialStore?:string;onPick?:(name:string)=>void}={}){
  const [reading,readPending]=useState(true);
  const [project,setProject]=useState(''),[source,setSource]=useState('');
  const {data,loading,error,refresh,refreshInBackground,mutate}=useSkuCategories();
  const [query,setQuery]=useState(''),[store,setStore]=useState(()=>data?.stores.find(s=>s.name===initialStore)?.id||''),[category,setCategory]=useState('');
  const [page,setPage]=useState(0),[selected,setSelected]=useState<Set<string>>(new Set());
  const [dialog,setDialog]=useState<Dialog|null>(null),[draft,setDraft]=useState(''),[target,setTarget]=useState('');
  const [busy,setBusy]=useState(false),[formError,setFormError]=useState(''),[message,setMessage]=useState('');
  const locked=useRef(false);
  const [sources,setSources]=useState<CostSource[]|null>(null),[costError,setCostError]=useState('');
  const [reference,setReference]=useState<SkuCategoryProduct|null>(null);
  const [lines,setLines]=useState<CostLine[]|null>(null),[importing,setImporting]=useState(false);
  const costRequest=useRef<AbortController|null>(null);
  function loadCosts(){
    costRequest.current?.abort();
    const ctrl=new AbortController();costRequest.current=ctrl;
    return readCosts(ctrl.signal).then(json=>{
      if(!ctrl.signal.aborted){setCostError('');setSources(json)}
    }).catch(e=>{if(!ctrl.signal.aborted){setSources(null);setCostError(e.message)}});
  }
  useEffect(()=>{void loadCosts();return ()=>costRequest.current?.abort();},[]);
  const costs=useMemo(()=>indexCosts(sources??[]),[sources]);
  const aliases=useMemo(()=>offerSkus(data?.products??[]),[data]);
  const keyFor=(p:SkuCategoryProduct)=>costKey(p.storeId,p.clientId,p.offer);
  function startCosts(items:SkuCategoryProduct[],detail=false){
    setMessage('');setCostError('');
    const selection=offerSkus(items),unique=new Map<string,CostLine>();
    for(const p of items){
      const key=keyFor(p),cost=costs.get(key),skus=selection.get(key)??[];
      const name=p.storeName+' · SKU '+p.sku;
      if(!p.offer||p.cataloged===false||!cost?.currency){
        if(detail){setReference(p);return}
        setCostError(name+(!p.offer?' 缺少货号':p.cataloged===false?' 尚无在售目录确认，暂不能批量修改定价':' 尚无可用价格快照'));return;
      }

      if(detail&&skus.length!==aliases.get(key)?.length){
        setLines([{product:p,cost,skus:aliases.get(key)!,readOnly:true}]);return;
      }
      if(skus.length!==aliases.get(key)?.length){
        setCostError(p.storeName+' · '+p.offer+' 共用一条成本记录，请一并勾选 SKU '+aliases.get(key)?.join('、'));return;
      }
      unique.set(key,{product:p,cost,skus});
    }
    if(unique.size>1000){setCostError('每次最多修改 1000 个货号');return;}
    setLines([...unique.values()]);
  }
  async function saveCosts(body:object,notice:string){
    const edit=body as {id?:string;action:string;records:{storeId?:string;offer:string;mode?:string}[]};
    const versions:Record<string,string|null>={};
    for(const row of edit.records){
      const store=sources?.find(s=>s.id===(row.storeId??edit.id));
      if(!store?.versions)throw Error('请刷新成本数据后重试');
      const model=edit.action==='models'||row.mode==='sheet';
      const key=(model?'sheet-model:':'price-cost:')+'sites-'+store.id+':'+encodeURIComponent(row.offer);
      versions[key]=store.versions[key]??null;
    }
    const res=await fetch('/api/sku-costs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,versions})});
    if(res.status===409){
      const conflict=await res.json() as {latest:{offer:string}[]};
      setLines(null);setImporting(false);setSources(null);
      await loadCosts();
      setMessage('成本已被他人或后台更新，本批未保存，请核对最新数据后重试。冲突货号：'+conflict.latest.map(r=>r.offer).join('、'));
      return;
    }
    if(!res.ok)throw Error((await res.json() as {error?:string}).error||'保存失败');
    try{localStorage.setItem('kroom:cost-revision',String(Date.now()));}catch{/* Same-tab navigation reads the saved records. */}
    setLines(null);setImporting(false);setMessage(notice);setSelected(new Set());setSources(null);
    await loadCosts();
  }
  useEffect(()=>{
    let mounted=true;
    void refreshInBackground(true).finally(()=>{if(mounted)readPending(false)});
    return ()=>{mounted=false};
  },[refreshInBackground]);
  const projects=useMemo(()=>[...new Set((data?.products??[]).flatMap(p=>p.master?.project?[p.master.project]:[]))].sort(),[data]);
  const names=useMemo(()=>new Map(data?.categories.map(c=>[c.id,c.name])),[data]);
  // Use the complete ID list so filtering, pagination and renaming preserve colors.
  const chipStyles=useMemo(()=>{
    const ids=(data?.categories??[]).map(c=>c.id).sort();
    return new Map(ids.map((id,i)=>[id,{'--category-tone':'0.125 '+((255+i*137.508)%360)} as CSSProperties]));
  },[data?.categories]);
  const rows=useMemo(()=>{
    const needle=query.trim().toLowerCase();
    return (data?.products??[]).filter(row=>
      (!matches||matches(row))&&(!store||row.storeId===store)&&(!category||(row.categoryId??UNCATEGORIZED)===category)&&
      (!project||row.master?.project===project)&&
      (!source||(source==='ops'?!!row.master:source==='only'?!row.master:row.cataloged===true))&&
      (!needle||[row.offer,row.sku,row.name,row.master?.name,row.master?.project,row.master?.offer].some(field=>field?.toLowerCase().includes(needle)))
    );
  },[data,store,category,query,project,source,matches]);
  const lastPage=Math.max(0,Math.ceil(rows.length/pageSize)-1);
  const currentPage=Math.min(page,lastPage);
  const visible=rows.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  const picked=useMemo(()=>rows.filter(row=>selected.has(productKey(row))),[rows,selected]);
  const [filter,setFilter]=useState({matches});
  if(filter.matches!==matches){setFilter({matches});if(matches){setPage(0);setSelected(new Set())}}
  const checked=visible.filter(row=>selected.has(productKey(row))).length;

  function resetSelection(){setPage(0);setSelected(new Set());}
  function toggle(items:SkuCategoryProduct[],on:boolean){
    setSelected(previous=>{
      const next=new Set(previous);
      for(const item of items){const key=productKey(item);if(on)next.add(key);else next.delete(key);}
      return next;
    });
  }
  function open(next:Dialog){
    setDialog(next);setFormError('');setMessage('');
    if(next.kind==='rename')setDraft(next.category.name);
    if(next.kind==='create')setDraft('');
    if(next.kind==='assign')setTarget(next.items.length===1?(next.items[0].categoryId??UNCATEGORIZED):'');
  }
  async function run(fn:()=>Promise<void>){
    if(locked.current)return;
    locked.current=true;setBusy(true);setFormError('');
    try{await fn();}catch(e){setFormError(e instanceof Error?e.message:'操作失败，请重试');}
    finally{locked.current=false;setBusy(false);}
  }
  async function deletePreview(id:string){
    const fresh=await refresh(true),item=fresh.categories.find(c=>c.id===id);
    if(!item){setDialog({kind:'taxonomy'});throw new Error('该分类已被删除');}
    setDialog({kind:'delete',category:item,revision:fresh.revision});
  }
  async function save(event:FormEvent){
    event.preventDefault();
    if(!dialog)return;
    await run(async()=>{
      if(dialog.kind==='assign'){
        if(!target)throw new Error('请选择目标分类');
        if(target!==UNCATEGORIZED&&!names.has(target))throw new Error('目标分类已删除，请重新选择');
        const items=dialog.items.map(({storeId,clientId,sku})=>({storeId,clientId,sku}));
        await mutate({action:'assign',categoryId:target===UNCATEGORIZED?null:target,items});
        setMessage('已将 '+format(items.length)+' 个 SKU 设为「'+(names.get(target)??'未分类')+'」');
        setSelected(new Set());setDialog(null);return;
      }
      if(dialog.kind==='delete'){
        try{
          await mutate({action:'delete',categoryId:dialog.category.id,expectedCount:dialog.category.count,revision:dialog.revision});
        }catch(e){
          if(!(e instanceof CategoryRequestError)||e.status!==409)throw e;
          await deletePreview(dialog.category.id);
          setFormError('分类数据已变化，请核对最新数量后再次确认');
          return;
        }
        setMessage('已删除「'+dialog.category.name+'」，'+format(dialog.category.count)+' 个 SKU 已归为未分类');
        setDialog({kind:'taxonomy'});return;
      }
      if(dialog.kind==='create'||dialog.kind==='rename'){
        const name=draft.trim();
        if(!name)throw new Error('请输入分类名称');
        await mutate(dialog.kind==='create'?{action:'create',name}:{action:'rename',categoryId:dialog.category.id,name});
        setMessage(dialog.kind==='create'?'已新建「'+name+'」':'已更名为「'+name+'」');
        setDialog({kind:'taxonomy'});
      }
    });
  }
  function close(){if(!locked.current){setDialog(null);setFormError('');}}
  const dialogTitle=dialog?.kind==='taxonomy'?'管理分类':dialog?.kind==='create'?'新建分类':dialog?.kind==='rename'?'重命名分类':dialog?.kind==='delete'?'删除分类':'设置商品分类';
  if(reading)return <section role="status" className="panel ops-connect">正在合并商品档案…</section>;
  return <section className="panel sku-category-panel"  aria-label="商品档案">
    <div className="panel-head sku-category-heading">
      <div><h2>商品档案</h2><p>{data?format(rows.length)+' 个 SKU · '+format(rows.filter(p=>p.master).length)+' 条运营档案 · CNY':'按店铺维护商品归属'}</p></div>
      <div className="sku-category-actions">
        <button type="button" className="button" disabled={!sources?.some(s=>s.rows.length)} onClick={()=>setImporting(true)}>导入成本与费用</button>
        <button type="button" className="button" disabled={!data} onClick={()=>open({kind:'taxonomy'})}><Tags size={16} aria-hidden="true"/>管理分类</button>
        <button type="button" className="button primary" disabled={!data} onClick={()=>open({kind:'create'})}><Plus size={16} aria-hidden="true"/>新建分类</button>
      </div>
    </div>
    <div className="sku-category-controls work-filter-surface">
      <label className="sku-category-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="搜索货号、SKU、品名或项目" placeholder="搜索货号、SKU、品名或项目" value={query} onChange={e=>{setQuery(e.target.value);resetSelection();}}/></label>
      {!matches&&<><FilterSelect aria-label="货号所属店铺" value={store} onValueChange={nextValue=>{setStore(nextValue);onPick?.(data?.stores.find(s=>s.id===nextValue)?.name||"");resetSelection();}}>
        <option value="">全部店铺</option>{data?.stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </FilterSelect>
      <FilterSelect aria-label="所属项目" value={project} onValueChange={v=>{setProject(v);resetSelection()}}>
        <option value="">全部项目</option>{projects.map(s=><option key={s} value={s}>{s}</option>)}
      </FilterSelect>
      </>}<FilterSelect aria-label="档案来源" value={source} onValueChange={v=>{setSource(v);resetSelection()}}>
        <option value="">全部来源</option><option value="ops">运营档案</option><option value="stock">库存目录</option><option value="only">缺运营档案</option>
      </FilterSelect>
      <SkuCategoryFilter value={category} onChange={v=>{setCategory(v);resetSelection();}}/>
      {(query||store||category||project||source)&&<button type="button" className="text-button" onClick={()=>{setStore('');onPick?.('');setSource('');setProject('');setQuery('');setCategory('');resetSelection();}}>清空筛选</button>}
    </div>
    {message&&!dialog&&<p className="sku-category-status" role="status">{message}</p>}
    {error&&<p className="form-error sku-category-status" role="alert">{error}</p>}
    {costError&&<p role="alert" className="form-error sku-category-status">{costError} {!sources&&<button className="text-button" onClick={()=>void loadCosts()}>重新读取</button>}</p>}
    {data&&<div className="sku-category-selection">
      <span>{picked.length?'已选 '+format(picked.length)+' 个 SKU':'共 '+format(rows.length)+' 个 SKU'}</span>
      {picked.length>0&&<button type="button" className="text-button" onClick={()=>setSelected(new Set())}>取消选择</button>}
      <button type="button" className="button" disabled={!picked.length} onClick={()=>open({kind:'assign',items:picked})}>批量设置分类</button>
      <button className="button primary" disabled={!picked.length||!sources?.some(s=>s.rows.length)} onClick={()=>startCosts(picked)}>批量修改成本{picked.length?'（'+picked.length+'）':''}</button>
    </div>}
    <div className="table-scroll"><table className="sku-category-table"><thead><tr>
      <th scope="col"><input type="checkbox" aria-label="全选当前页 SKU" checked={visible.length>0&&checked===visible.length}
        ref={el=>{if(el)el.indeterminate=checked>0&&checked<visible.length;}} disabled={!visible.length} onChange={e=>toggle(visible,e.target.checked)}/></th>
      {['SKU','货号','品名','所属项目','店铺','采购价','打包价','总价','分类','定价成本'].map(title=><th scope="col" key={title} className={['采购价','打包价','总价','定价成本'].includes(title)?'num':undefined}>{title}</th>)}
    </tr></thead><tbody>
      {visible.map(row=><tr key={productKey(row)}>
        <td><input type="checkbox" aria-label={'选择 '+row.storeName+' SKU '+row.sku} checked={selected.has(productKey(row))} onChange={e=>toggle([row],e.target.checked)}/></td>
        <td>{row.sku}</td>
        <td className="sku-category-offer">{row.offer||'—'}{row.master?.offer&&row.offer!==row.master.offer&&<small>运营货号 {row.master.offer}</small>}</td>
        <td className="sku-category-product-name" title={row.name}>{row.master?.name||row.name||'—'}</td>
        <td>{row.master?.project||'—'}</td><td>{row.storeName}</td>
        <td className="num">{cny(row.master?.purchase)}</td><td className="num">{cny(row.master?.pack)}</td>
        <td className="num"><b>{cny(row.master?.total)}</b></td>
        <td><button type="button" title="设置分类" onClick={()=>open({kind:'assign',items:[row]})} className="sku-category-chip" style={chipStyles.get(row.categoryId??'')}>{names.get(row.categoryId??'')??'未分类'}</button></td>
        <td className="num">{(()=>{
          const c=row.offer?costs.get(keyFor(row)):undefined;
          return <button className="text-button sku-total" disabled={!sources} aria-label={'查看 '+row.storeName+' SKU '+row.sku+' 总成本'} onClick={()=>startCosts([row],true)}>
            {!sources?(costError?'读取失败':'读取中…'):!row.offer?'缺少货号':!c?.currency?(row.master?.offer?'查看档案':'待采集价格'):c.total==null?'待补参数':c.total.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})+' '+c.currency}
          </button>;
        })()}</td>
      </tr>)}
      {!visible.length&&<tr><td className="sku-category-empty" colSpan={11}>{loading?'正在读取商品…':!data?'暂时无法读取商品':data.products.length?'没有符合条件的商品':'暂无已识别 SKU 的商品'}</td></tr>}
    </tbody></table></div>
    {lastPage>0&&<div className="sku-category-pagination">
      <button type="button" className="button" disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>上一页</button>
      <span>第 {currentPage+1} / {lastPage+1} 页</span>
      <button type="button" className="button" disabled={currentPage===lastPage} onClick={()=>setPage(currentPage+1)}>下一页</button>
    </div>}
    {reference&&<FeeDialog title="成本与货号" locked={false} onClose={()=>setReference(null)}>
      <dl className="cost-reference">
        <dt>店铺</dt><dd>{reference.storeName}</dd>
        <dt>SKU</dt><dd>{reference.sku}</dd>
        <dt>品名</dt><dd>{reference.master?.name||reference.name}</dd>
        <dt>档案货号</dt><dd>{reference.master?.offer||'暂无记录'}</dd>
        <dt>在售目录</dt><dd>{reference.cataloged?reference.offer:'暂无目录记录，无法确认在售状态'}</dd>
        <dt>采购价</dt><dd>{cny(reference.master?.purchase)}</dd>
        <dt>打包价</dt><dd>{cny(reference.master?.pack)}</dd>
        <dt>档案总价 · CNY</dt><dd><strong>{cny(reference.master?.total)}</strong></dd>
        <dt>定价成本</dt><dd>{costs.get(keyFor(reference))?.currency?'已匹配价格快照，待目录确认':'暂无价格快照'}</dd>
      </dl>
    </FeeDialog>}
    {lines&&<CostEditor lines={lines} onSave={saveCosts} onClose={()=>setLines(null)}/>}
    {importing&&sources&&<CostImport stores={sources} initial={sources.find(s=>s.id===store)?.id??''} onClose={()=>setImporting(false)} onSave={saveCosts}/>}
    {dialog&&<FeeDialog key={dialog.kind} title={dialogTitle} locked={busy} onClose={close}>
      {dialog.kind==='taxonomy'?<>
        <div className="sku-category-taxonomy">
          {data?.categories.map(c=><div key={c.id} className="sku-category-taxonomy-row"><span><b className="sku-category-chip" style={chipStyles.get(c.id)}>{c.name}</b><small>{format(c.count)} 个 SKU</small></span>
            <button type="button" className="text-button" disabled={busy} onClick={()=>open({kind:'rename',category:c})}>重命名</button>
            <button type="button" className="text-button sku-category-danger" disabled={busy} onClick={()=>void run(()=>deletePreview(c.id))}>删除</button></div>)}
          {!data?.categories.length&&<p className="muted-text">尚未创建分类</p>}
        </div>
        {message&&<p role="status">{message}</p>}
        {formError&&<p role="alert" className="form-error">{formError}</p>}
        <div className="modal-actions"><button type="button" className="button" disabled={busy} onClick={close}>完成</button>
          <button type="button" className="button primary" disabled={busy} onClick={()=>open({kind:'create'})}>新建分类</button></div>
      </>:<form onSubmit={save}>
        {dialog.kind==='assign'&&<>
          <p className="sku-category-confirm">已选 <strong>{format(dialog.items.length)}</strong> 个 SKU</p>
          {dialog.items.length===1&&<p className="sku-category-muted">{dialog.items[0].storeName} · {dialog.items[0].offer||dialog.items[0].sku} · SKU {dialog.items[0].sku}</p>}
          <label className="sku-category-field">目标分类<select required value={target} onChange={e=>setTarget(e.target.value)}>
            <option value="" disabled>请选择目标分类</option><option value={UNCATEGORIZED}>未分类（移除分类）</option>
            {data?.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        </>}
        {(dialog.kind==='rename'||dialog.kind==='create')&&<label className="sku-category-field">分类名称<input autoFocus required maxLength={80} value={draft} onChange={e=>setDraft(e.target.value)}/></label>}
        {dialog.kind==='delete'&&<p className="sku-category-confirm">确认删除「<strong>{dialog.category.name}</strong>」？当前关联的 <strong>{format(dialog.category.count)}</strong> 个 SKU 将归为「未分类」。商品与历史记录均会保留。</p>}
        {formError&&<p className="form-error" role="alert">{formError}</p>}
        <div className="modal-actions"><button type="button" className="button" disabled={busy} onClick={()=>dialog.kind==='assign'?close():open({kind:'taxonomy'})}>取消</button>
          <button className={'button '+(dialog.kind==='delete'?'sku-category-danger':'primary')} disabled={busy||(dialog.kind==='assign'&&!target)}>
            {busy?'正在保存…':dialog.kind==='delete'?'确认删除':dialog.kind==='assign'?'确认设置':'保存分类'}</button></div>
      </form>}
    </FeeDialog>}
  </section>;
}
