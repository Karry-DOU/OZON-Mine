'use client';
import {useState} from 'react';
import {columns,groups,type RecordRow,type SheetRow} from '../lib/lite-master';
import {methods} from '../lib/period-accounting';

type Props={tab:'产品参数'|'费用映射';rows:RecordRow[];onPreview:(row:SheetRow)=>Promise<void>};
export function MasterTable({tab,rows,onPreview}:Props){
 const [query,search]=useState(''),[page,go]=useState(0);
 const [editing,edit]=useState<SheetRow>();
 const product=tab==='产品参数',labels=columns[tab],size=40;
 const filtered=rows.filter(r=>r.cells.some(v=>String(v??'').toLowerCase().includes(query.trim().toLowerCase())));
 const pages=Math.max(1,Math.ceil(filtered.length/size));
 function update(i:number,value:string){
  if(!editing)return;
  const cells=editing.cells.slice();
  cells[i]=value===''?null:product&&i>=8?Number(value):value;
  edit({...editing,cells});
 }
 if(editing)return <section className="dc-editor">
  <h3>修订{tab}</h3>
  <div className="dc-fields">{labels.map((label,i)=>{
   const fixed=product?i<3:i===0||i===5||i===6&&!editing.cells[0];
   const options=product?null:i===2?groups:i===4?methods:null;
   const numeric=product&&i>=8;
   return <label key={label}>{label}
    {options?<select value={String(editing.cells[i]??'')} onChange={e=>update(i,e.target.value)}>
     <option value="">未设置</option>{options.map(v=><option key={v}>{v}</option>)}
    </select>:<input type={numeric?'number':'text'} min={numeric?0:undefined} step={numeric?i<11?0.01:0.001:undefined}
      readOnly={fixed} value={editing.cells[i]??''} onChange={e=>update(i,e.target.value)}/>}
   </label>;
  })}</div>
  <div className="lite-bar"><button type="button" onClick={()=>edit(undefined)}>取消修订</button>
   <button type="button" className="ledger-action" onClick={()=>void onPreview(editing)}>预览修订</button>
  </div>
 </section>;
 return <>
  <div className="dc-line"><h3>{tab} · {filtered.length} 条</h3>
   <input aria-label="筛选母版记录" type="search" placeholder={product?'查找 SKU、货号或品名':'查找费用代码或俄文原名'} value={query} onChange={e=>{search(e.target.value);go(0)}}/>
  </div>
  <div className="wb-table-scroll"><table className="wb-table" style={{minWidth:labels.length*144+82}}>
   <thead><tr><th>操作</th>{labels.map(label=><th key={label}>{label}</th>)}</tr></thead>
   <tbody>{filtered.slice(page*size,(page+1)*size).map((r,i)=><tr key={i}>
    <td><button type="button" onClick={()=>edit({tab,line:i+page*size+1,cells:r.cells.slice()})}>修订</button></td>
    {r.cells.map((v,j)=><td key={j} className={!product&&j===6?'fee-raw':''}>{v??'—'}</td>)}
   </tr>)}</tbody>
  </table></div>
  {!filtered.length?<p>暂无匹配的{tab}记录</p>:pages>1&&<div className="lite-bar"><button disabled={!page} onClick={()=>go(page-1)}>上一页</button>
    {page+1} / {pages}<button disabled={page+1>=pages} onClick={()=>go(page+1)}>下一页</button></div>}
 </>;
}
