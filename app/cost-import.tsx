'use client';
import {useRef,useState} from 'react';
import {FeeDialog} from './price-fees';
import type {SaveCosts} from './cost-editor';
import {checkFeeRecords,fees,type FeeRecord} from '../lib/profit';
import type {SheetModel} from '../lib/sheet-profit';
import type {CostSource} from '../lib/sku-costs';

export function CostImport({stores,initial,onSave,onClose}:{stores:CostSource[];initial:string;onSave:SaveCosts;onClose:()=>void}){
  const [id,setId]=useState(initial||stores[0]?.id);
  const store=stores.find(s=>s.id===id);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [preview,setPreview]=useState<{action:'models'|'costs';records:(FeeRecord|SheetModel)[];skipped:number}|null>(null);
  const sheet=useRef<HTMLInputElement>(null),simple=useRef<HTMLInputElement>(null);
  async function run(fn:()=>Promise<void>){
    if(busy||!store)return;
    setBusy(true);setError('');
    try{await fn();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function read(file:File|undefined,model:boolean){
    if(!file||!store)return;
    await run(async()=>{
      if(model){
        const {readProfitWorkbook}=await import('../lib/sheet-import');
        const {models,skipped}=await readProfitWorkbook(file,store.name,store.rows);
        setPreview({action:'models',records:models,skipped});
      }else{
        const {readFeeFile}=await import('../lib/fee-workbook');
        setPreview({action:'costs',records:checkFeeRecords(await readFeeFile(file,id),store.rows),skipped:0});
      }
    });
  }
  return <FeeDialog title={preview?'确认导入成本与费用':'导入成本与费用'} locked={busy} onClose={onClose}>
    {preview&&store?<><p>{store.name} · {preview.records.length} 个货号 · 跳过 {preview.skipped} 个</p>
      <p className="fee-caption">{preview.action==='models'?'将替换原表测算参数，保留已有打包成本。':'仅更新简版费用，空白保留原值。已启用原表的商品仍以原表为准。'}</p>
      <div className="table-scroll cost-grid"><table className="fee-detail"><thead><tr><th>货号</th><th>拟更新内容</th></tr></thead><tbody>
        {preview.records.map(r=><tr key={r.offer}><th>{r.offer}</th><td>{'inputs' in r?'原表 · 采购 '+(r.inputs.purchase??'未设置')+' / 头程 '+(r.inputs.inbound??'未设置')+' CNY':fees.filter(f=>r.overrides[f.key]!=null).map(f=>f.label+' '+r.overrides[f.key]+(f.key==='commission'?'%':' '+r.currency)).join('、')}</td></tr>)}
      </tbody></table></div>
      <div className="modal-actions"><button className="button" disabled={busy} onClick={()=>setPreview(null)}>返回</button>
        <button className="button primary" disabled={busy||!preview.records.length} onClick={()=>run(()=>onSave({id,clientId:store.clientId,action:preview.action,records:preview.records},'已导入 '+preview.records.length+' 个货号'))}>确认导入</button></div>
    </>:<>
      <label className="sku-category-field">店铺<select value={id} disabled={busy} onChange={e=>{setId(e.target.value);setError('');}}>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <input ref={sheet} type="file" hidden accept=".xlsx" onChange={e=>{void read(e.target.files?.[0],true);e.target.value='';}}/>
      <input ref={simple} type="file" hidden accept=".xlsx,.csv" onChange={e=>{void read(e.target.files?.[0],false);e.target.value='';}}/>
      <fieldset disabled={busy||!store?.rows.length} className="cost-more"><button className="button" onClick={()=>run(async()=>{const {downloadFeeTemplate}=await import('../lib/fee-workbook');await downloadFeeTemplate(id,store!.rows);})}>下载费用模板</button>
        <button className="button" onClick={()=>simple.current?.click()}>导入费用表</button>
        <button className="button" onClick={()=>sheet.current?.click()}>导入利润测算原表</button></fieldset>
      {!store?.rows.length&&<p>请先在价格监控中同步该店铺的商品。</p>}</>}
    {error&&<p className="notice error" role="alert">{error}</p>}
  </FeeDialog>;
}
