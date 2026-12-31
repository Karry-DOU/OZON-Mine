'use client';
import {useMemo,useState} from 'react';
import {syncedPeriod,type PeriodReport} from '../lib/period-accounting';
import type {WindowData} from '../lib/lite-master';

const money=(v:number)=>v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const errorText=(e:unknown)=>e instanceof Error?e.message:'无法核对当前期间';
export function PeriodBreakdown({data}:{data:WindowData}){
 const [local,setLocal]=useState<PeriodReport>(),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const synced=useMemo(()=>{
  try{return syncedPeriod(data)}catch(e){return errorText(e)}
 },[data]);
 const report=local??synced;
 const shop=(id:string)=>local?id:data.stores.find(s=>s.id===id)?.name??id;
 async function check(file:File){
  setError('');setBusy(true);setLocal(undefined);
  try{
   if(!/\.xlsx$/i.test(file.name)||file.size>32*1024*1024)throw Error('请选择 32 MB 以内的原母版 xlsx 文件');
   const [{workbook},{originalPeriod}]=await Promise.all([import('../lib/workbook'),import('../lib/original-period')]);
   const book=await workbook();
   await book.xlsx.load(await file.arrayBuffer(),{ignoreNodes:['drawing','picture','dataValidations','conditionalFormatting','extLst']});
   setLocal(originalPeriod(book,data.master,data.start,data.end));
  }catch(e){setError(errorText(e))}finally{setBusy(false)}
 }
 if(!data.master.some(r=>r.tab==='费用映射'&&['同店分摊','超时明细','推广分析','结算销售','退佣冲销'].includes(String(r.cells[4]))))
  return <p>导入新版费用映射后可查看同店分摊。</p>;
 return <section>
  <h3>SKU 分摊与结算 · {local?'原表复算':'已同步明细'} · {data.start} 至 {data.end}</h3>
  <p>选定期间内，空 SKU 的分摊费用按同店销售额占比分配。同店销售额为零时按在册 SKU 数均分。费用以支出为正，返还为负。</p>
  {!data.standalone&&<><p>可选择原母版在本机复算完整周或月。使用原表商品档案、订单及各项明细，并按已导入规则匹配俄文原名。仅替换本节预览，不上传、不写入，也不与同步数据相加。</p>
  <div className="lite-bar">
   <label>本机复算 <input disabled={busy} type="file" accept=".xlsx" onChange={e=>{
    const file=e.target.files?.[0];e.target.value='';if(file)void check(file);
   }}/></label>
   {busy&&<span>正在读取原表…</span>}
   {local&&<button type="button" onClick={()=>setLocal(undefined)}>返回已同步明细</button>}
  </div>
  {error&&<p role="alert">{error}</p>}</>}
  {!local&&<p>同步预览仅按已同步订单的生效金额计算分摊。缺少完整的超时明细、SKU 推广或结算字段时，相关项目需单独核对。下方流水净额已含原始费用，请勿重复加总。</p>}
  {typeof report==='string'?<p role="alert">{report}</p>:<>
   {report.issues.length>0&&<details><summary>未归集或缺字段 · {report.issues.length} 组</summary>
    <div className="lite-scroll"><table><thead><tr><th>店铺</th><th>SKU</th><th>原因</th><th>行数</th><th>来源合计 ₽</th></tr></thead>
    <tbody>{report.issues.map((r,i)=><tr key={i}><td>{shop(r.store)||'—'}</td><td>{r.sku||'—'}</td><td>{r.reason}</td><td>{r.count}</td><td>{r.reason.startsWith('缺原表')?'—':money(r.amount)}</td></tr>)}</tbody></table></div>
   </details>}
   <div className="lite-scroll"><table><thead><tr>
    <th>店铺</th><th>SKU</th><th>销售额 ₽</th><th>分摊权重</th><th>分摊额 ₽</th>
    {local&&<><th>仓储 ₽</th><th>推广 ₽</th><th>结算量</th><th>结算额 ₽</th></>}
   </tr></thead><tbody>
   {report.rows.map((r,i)=><tr key={i}>
    <td>{shop(r.store)}</td><td>{r.sku}</td><td>{money(r.sales)}</td><td>{(r.weight*100).toFixed(4)}%</td><td>{money(r.shared)}</td>
    {local&&<><td>{money(r.costs['仓储费']??0)}</td><td>{money(r.costs['推广费']??0)}</td><td>{r.quantity}</td><td>{money(r.revenue)}</td></>}
   </tr>)}
   </tbody></table></div>
  </>}
 </section>;
}
