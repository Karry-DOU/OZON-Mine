'use client';
import {useState} from 'react';
import {methods} from '../lib/period-accounting';
import {groups,type WindowData,type SheetRow} from '../lib/lite-master';
import {pendingFees,type PendingFee} from '../lib/fee-review';
import {exportPending} from '../lib/lite-files';

type Props={data:WindowData;run:(fn:()=>Promise<void>)=>Promise<void>;send:(rows:SheetRow[])=>Promise<void>};
const rub=(cents:number)=>(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
function Rule({item,onPreview,close}:{item:PendingFee;onPreview:(row:SheetRow)=>void;close:()=>void}){
 const [label,setLabel]=useState(item.label.startsWith('Ozon 费用 #')?'':item.label);
 const [category,setCategory]=useState(''),[sub,setSub]=useState(''),[owner,setOwner]=useState('按流水');
 const [date,setDate]=useState(item.first);
 const [byName,chooseName]=useState(!item.code);
 return <section className="lite-rule">
  <strong>确认分类　{item.code||'无代码'}　<span className="fee-raw">{item.name||item.label}</span></strong>
  <div className="lite-bar">
   <label>匹配依据 <select value={byName?'name':'code'} onChange={e=>chooseName(e.target.value==='name')}>
    {item.code&&<option value="code">费用代码优先</option>}{item.name&&<option value="name">只建原名规则</option>}
   </select></label>
   <label>生效日 <input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
   <label>中文名称 <input maxLength={240} value={label} onChange={e=>setLabel(e.target.value)}/></label>
   <label>一级分类 <select value={category} onChange={e=>setCategory(e.target.value)}>
    <option value="">请选择</option>{groups.slice(1).map(g=><option key={g}>{g}</option>)}</select></label>
   <label>二级分类 <input maxLength={240} value={sub} onChange={e=>setSub(e.target.value)}/></label>
   <label>归属 <select value={owner} onChange={e=>setOwner(e.target.value)}>{methods.map(m=><option key={m}>{m}</option>)}</select></label>
  </div>
  <p>规则适用于全部店铺，生效日留空表示基础规则。{byName?'仅在代码未命中时按原名匹配。':'同一代码的所有原名均会生效。'} 保存前请核对影响范围。</p>
  <div className="lite-bar"><button onClick={close}>取消</button>
   <button className="ledger-action" disabled={!category||!label.trim()} onClick={()=>onPreview({tab:'费用映射',line:1,
    cells:[byName?null:item.code,label,category,sub||null,owner,date||null,item.name||null]})}>预览分类</button>
  </div>
 </section>;
}
export function FeeReview({data,run,send}:Props){
 const [store,setStore]=useState(''),[query,setQuery]=useState(''),[selected,select]=useState(''),[page,turn]=useState(0);
 const rows=pendingFees(data.facts,store,query.trim()),item=rows.find(r=>r.key===selected);
 const reset=()=>{select('');turn(0)};
 const count=rows.reduce((n,t)=>n+t.items.length,0),size=30;
 const storeName=(id:unknown)=>data.stores.find(s=>s.id===id)?.name??String(id);
 return <>
  <p>只列出代码未命中、俄文原名也无法唯一匹配的流水。已按原名匹配的无代码费用不会重复列出。未拆分流水单独核对。</p>
  <div className="lite-bar">
   <select aria-label="待确认店铺" value={store} onChange={e=>{reset();setStore(e.target.value)}}><option value="">全部店铺</option>
    {data.stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
   <input aria-label="搜索待确认费用" placeholder="代码、俄文原名或流水编号" value={query} onChange={e=>{reset();setQuery(e.target.value)}}/>
   <b>{rows.length} 组 · {count} 行 · 净额 ₽ {rub(rows.reduce((n,t)=>n+t.effective,0))}</b>
   <button disabled={!rows.length} onClick={()=>run(()=>exportPending(rows,data.stores))}>导出待确认清单</button>
  </div>
  {item&&<Rule key={item.key} item={item} close={()=>select('')} onPreview={row=>run(()=>send([row]))}/>}
  {!rows.length?<p>{store||query?'当前筛选没有待确认费用。':data.totals.feeRows?'当前期间没有未匹配的费用。':'当前期间暂无可匹配的费用流水。'}</p>:
   <div className="lite-scroll fee-review"><table><thead><tr>
    {['费用代码','俄文原名 / 流水名称','原因','行数','原净额 ₽','生效净额 ₽','店铺与明细','操作'].map(h=><th key={h}>{h}</th>)}
   </tr></thead><tbody>{rows.slice(page*size,(page+1)*size).map(g=><tr key={g.key} data-current={g===item}>
    <td data-title="代码">{g.code||'—'}</td><td data-title="名称"><span className="fee-raw">{g.name||'未提供原名'}</span><br/>{g.label}</td>
    <td data-title="原因">{g.reason}</td><td data-title="行数">{g.items.length}</td>
    <td data-title="原净额 ₽">{rub(g.original)}</td><td data-title="生效净额 ₽">{rub(g.effective)}</td>
    <td data-title="明细"><details><summary>{new Set(g.items.map(f=>f.cells[0])).size} 家店铺</summary>
     {g.items.slice(0,5).map((f,i)=><p key={i}>{storeName(f.cells[0])} · {f.cells[1]} · {f.cells[2]} · ₽ {f.cells[7]}</p>)}
     {g.items.length>5&&<small>导出查看全部流水</small>}</details></td>
    <td data-title="操作">{g.code||g.name?<button onClick={()=>select(g.key)}>确认分类</button>:'请重新同步'}</td>
   </tr>)}</tbody></table></div>}
  {rows.length>size&&<div className="lite-bar"><button disabled={!page} onClick={()=>turn(page-1)}>上一页</button>
   {page+1} / {Math.ceil(rows.length/size)}<button disabled={(page+1)*size>=rows.length} onClick={()=>turn(page+1)}>下一页</button></div>}
 </>;
}
