import {feeMatcher,russian,type FeeMatch} from './fee-rules.ts';
import {methods} from './period-accounting.ts';
import {lineCents} from './cloud-price.ts';
import type {CloudDay,Line} from './cloud-source';

export const columns={"产品参数":["店铺ID","Ozon SKU","生效日期","商家货号","中文品名","一级分类","二级分类","产品系列","采购费 CNY","包装费 CNY","头程费 CNY","长 cm","宽 cm","高 cm","毛重 kg"],"费用映射":["费用代码","中文名称","一级分类","二级分类","归属方式","生效日期","俄文原名"],"数据修正":["店铺ID","业务日期","业务编号","Ozon SKU","修正字段","费用代码","API原值","当前值","操作","修正值","修正原因"]};
export const fields=["订单单价","订单件数","费用金额","退货件数","广告花费"];
export const groups=["待分类","平台费用","物流费用","退货费用","仓储费用","推广费用","入库费用","赔偿与调整","罚款","店铺服务","其他","结算相关"];
export type Tab=keyof typeof columns;
export type SheetRow={tab:Tab;line:number;cells:Line;storeName?:string};
export type RecordRow={tab:Tab;cells:Line;at:string;by:string};
export type Change={key:string;before:RecordRow|null;after:RecordRow};
export type Fact={
 key:string;cells:Line;state:string;label:string;by:string;at:string;locked:boolean;category?:string;via?:FeeMatch;originalName?:string;
};
export type WindowData={
 standalone?:boolean;start:string;end:string;revision:string;stores:{id:string;name:string;bound?:boolean}[];
 master:RecordRow[];facts:Fact[];history:Change[];totals:Totals;coverage:string;
 products:ProductSummary[];expenses:FeeSummary[];
};
export type Preview={retired?:RecordRow[];changes:Change[];before:Totals;after:Totals;revision:string;digest:string};
export const validDay=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const money=(v:number)=>Math.round(v*100)/100;
const keyOf=(...values:Line)=>JSON.stringify(values);
export function rowKey(tab:Tab,c:Line){
 if(tab==='数据修正')return 'e:'+c[1]+':'+keyOf(...c.slice(0,6));
 if(tab==='费用映射'&&!c[0])return 'f:'+keyOf(null,c[5],c[6]);
 return tab==='产品参数'?'p:'+keyOf(...c.slice(0,3)):'f:'+keyOf(c[0],c[5]);
}
function decimal(v:unknown,scale=2,signed=false){
 return typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e10&&(signed||v>=0)&&
  new RegExp('^-?\\d+(?:\\.\\d{1,'+scale+'})?$').test(String(v));
}
export function validateRow(input:SheetRow,stores:Set<string>){
 if(!input||!Object.hasOwn(columns,input.tab)||!Array.isArray(input.cells)||input.cells.length!==columns[input.tab].length)
  throw Error('导入结构不匹配');
 const {tab,line}=input;
 const fail=(reason:string):never=>{throw Error(tab+' 第 '+line+' 行，'+reason)};
 const c=input.cells.map((v,i)=>{
  if(v===null||typeof v==='number'&&Number.isFinite(v))return v;
  if(typeof v!=='string'||v.length>240||/[\u0000-\u001f]/.test(v))return fail('含无效字符、公式或过长的内容');
  if(tab==='费用映射'&&i===6&&v.trim())return v;
  return v.trim()||null;
 });
 function text(i:number,required=false){
  if((required||c[i]!==null)&&typeof c[i]!=='string')fail(columns[tab][i]+' 须为文本，请核对编号和前导零');
 }
 text(0,tab!=='费用映射');
 if(tab!=='费用映射'&&!stores.has(String(c[0])))fail('找不到已启用的店铺ID');
 if(tab==='产品参数'){
  text(1,true);
  if(!validDay(String(c[2])))fail('请填写有效的生效日期');
  for(let i=3;i<8;i++)text(i);
  for(let i=8;i<c.length;i++)if(c[i]!==null&&!decimal(c[i],i<11?2:3))fail(columns[tab][i]+' 须为非负数，费用最多两位小数，尺寸重量最多三位');
 }else if(tab==='费用映射'){
  if(!c[0]&&!russian(c[6]))fail('费用代码和俄文原名至少填写一项');
  if(c[0]!==null&&!/^[1-9]\d{0,11}$/.test(String(c[0])))fail('费用代码须为正整数文本');
  text(1,true);text(3);text(6);
  const deferred=c[4]===null&&russian(c[6])&&/-(平摊|超时另计)$/.test(String(c[3]));
  if(!groups.includes(String(c[2]))||(!deferred&&!methods.includes(String(c[4]))))fail('请从下拉框选择分类和归属方式');
  if(c[5]!==null&&!validDay(String(c[5])))fail('生效日期有误');
 }else{
  if(!validDay(String(c[1]))||!fields.includes(String(c[4])))fail('日期或修正字段有误');
  text(2,true);text(3);text(5);text(10,true);
  if(!['修正','恢复'].includes(String(c[8])))fail('请选择操作');
  if(c[8]==='恢复'){
   if(c[9]!==null)fail('恢复时请留空修正值');
  }else{
   const count=String(c[4]).endsWith('件数');
   if(!decimal(c[9],c[4]==='订单单价'?8:2,c[4]==='费用金额')||count&&!Number.isSafeInteger(c[9]))fail('金额或件数不正确，件数须为非负整数');
  }
 }
 return c;
}

export function productIndex(records:RecordRow[]){
 const rows=new Map<string,Line[]>();
 for(const record of records)if(record.tab==='产品参数'){
  const c=record.cells,id=keyOf(c[0],c[1]);
  const list=rows.get(id)??[];list.push(c);rows.set(id,list);
 }
 const i=2;
 for(const list of rows.values())list.sort((a,b)=>String(b[i]??'').localeCompare(String(a[i]??'')));
 return (day:string,...ids:Line)=>rows.get(keyOf(...ids))?.find(c=>String(c[i]??'')<=day);
}

function emptyTotals(){
 return {sales:0,units:0,fees:0,returned:0,ads:0,conflicts:0,adjusted:0,missing:0,unmapped:0,byCode:0,byName:0,unmatched:0,costCny:0,
  unassigned:0,unresolved:0,orderRows:0,feeRows:0,returnRows:0,adRows:0};
}
type Totals=ReturnType<typeof emptyTotals>;
type ProductSummary={store:string;category:string;sub:string;units:number;sales:number;cost:number;missing:number};
type FeeSummary={store:string;category:string;sub:string;lines:number;original:number;effective:number;shopAmount:number};
type Target={cells:Line;label:string;apply:(v:number)=>void;category?:string;via?:FeeMatch;originalName?:string;locked?:boolean};

export type FinanceSource={storeId:string;rule?:Line;code:string;label:string;units?:number;issue?:string};

// Operate only on an in-memory clone. The published daily partitions stay untouched.
export function projectDays(raw:CloudDay[],records:RecordRow[]){
 const days=structuredClone(raw),product=productIndex(records),fee=feeMatcher(records);
 const edits=new Map(records.filter(r=>r.tab==='数据修正'&&r.cells[8]==='修正').map(r=>[rowKey(r.tab,r.cells),r]));
 const targets:Target[]=[],facts:Fact[]=[],totals=emptyTotals();
 const products=new Map<string,ProductSummary>(),expenses=new Map<string,FeeSummary>();
 const financeSources=new Map<Line,FinanceSource>();
 const finish:(()=>void)[]=[];
 for(const block of days){
  const {day,storeId}=block;
  const add=(id:Line[number],sku:Line[number],field:string,code:string|null,original:number,label:string,apply:Target['apply'],category?:string,locked=false,via?:FeeMatch,originalName?:string)=>{
   targets.push({cells:[storeId,day,String(id??''),sku?String(sku):null,field,code||null,original],label,apply,category,via,originalName,locked:locked||!id||!Number.isFinite(original)});
  };
  if(block.kind==='ads'){
   for(const a of block.ads){
    if(a.spend==null)continue;
    add(a.campaignId,null,'广告花费',null,a.spend,a.title,v=>{a.spend=v});
    finish.push(()=>{totals.adRows++;totals.ads+=a.spend??0});
   }
   continue;
  }
  for(const [i,r] of block.orderLines.entries()){
   const p=product(day,storeId,r[2]);
   if(p?.[4])r[3]=p[4];
   const category=String(p?.[5]??'未分类'),sub=String(p?.[6]??'未分类');
   const productKey=keyOf(storeId,category,sub);
   const item=products.get(productKey)??{store:storeId,category,sub,units:0,sales:0,cost:0,missing:0};
   products.set(productKey,item);
   const q=Number(r[7]),sum=Number(r[8]),unit=block.prices?.[i];
   let price=Number(unit??(sum/q).toFixed(8));
   const base=price;
   // Legacy reports retain just the rounded total, so never infer a source price for an edit.
   const legacy=unit==null;
   add(r[5],r[2],'订单单价',null,base,String(r[3]),v=>{price=v},undefined,legacy);
   add(r[5],r[2],'订单件数',null,q,String(r[3]),v=>{r[7]=v},undefined,legacy);
   finish.push(()=>{
    if(price!==base||r[7]!==q)r[8]=!r[7]?0:lineCents(price===base&&unit!=null?unit:price,Number(r[7]))/100;
    totals.orderRows++;totals.sales+=Number(r[8]);totals.units+=Number(r[7]);
    item.units+=Number(r[7]);item.sales=money(item.sales+Number(r[8]));
    if(r[7]){
     const costs=p?.slice(8,11);
     if(!costs||costs.length!==3||costs.some(n=>n===null)){totals.missing++;item.missing++}
     else {
      const cost=costs.reduce<number>((s,n)=>s+Number(n),0)*Number(r[7]);
      totals.costCny+=cost;item.cost=money(item.cost+cost);
     }
    }
   });
  }
  const match=fee(day);
  for(const [i,r] of block.finance.entries()){
   const code=String(block.feeCodes?.[i]||'');
   // Sidecar keyed by the cloned row preserves rule identity without changing Excel's 10 columns.
   const source:FinanceSource={storeId,code,label:String(r[5]),units:block.settledUnits?.[i],issue:block.financeIssues?.[i]};
   financeSources.set(r,source);
   if(['销售入账','销售冲回'].includes(source.label))continue;
   if(source.label==='未拆分流水 · 待核实'){totals.unresolved++;continue}
   const originalName=russian(block.feeOriginals?.[i])||russian(block.feeNames?.[code])||russian(r[5]);
   const {rule,via}=match(code,originalName);
   source.rule=rule;
   if(via==='费用代码')totals.byCode++;
   else if(via==='俄文原名')totals.byName++;
   else totals.unmatched++;
   const category=String(rule?.[2]||'待分类');
   if(category==='待分类')totals.unmapped++;
   const sku=r[2],label=String(rule?.[1]||r[5]),sub=String(rule?.[3]||label);
   const feeKey=keyOf(storeId,category,sub);
   const bucket=expenses.get(feeKey)??{store:storeId,category,sub,lines:0,original:0,effective:0,shopAmount:0};
   expenses.set(feeKey,bucket);
   if(rule?.[4]==='店铺')r[2]='';
   // Do not reuse a translated name as an accounting discriminator.
   r[5]=category+' / '+String(rule?.[3]||label)+(rule?.[3]&&label!==rule[3]?' / '+label:'');
   add(r[9],sku,'费用金额',code,Number(r[6]),label,v=>{r[7]=v},category,!code,via,originalName);
   finish.push(()=>{
    totals.feeRows++;totals.fees+=Number(r[7]);bucket.lines++;
    bucket.original=money(bucket.original+Number(r[6]));
    bucket.effective=money(bucket.effective+Number(r[7]));
    if(!r[2]){totals.unassigned+=Number(r[7]);bucket.shopAmount=money(bucket.shopAmount+Number(r[7]))}
   });
  }
  for(const r of block.returns){
   const p=product(day,storeId,r[2]);if(p?.[4])r[3]=p[4];
   add(r[11],r[2],'退货件数',null,Number(r[7]),String(r[3]),v=>{r[7]=v});
   finish.push(()=>{totals.returnRows++;totals.returned+=Number(r[7])});
  }
 }
 const counts=new Map<string,number>();
 for(const t of targets){const k=rowKey('数据修正',t.cells);counts.set(k,(counts.get(k)||0)+1)}
 for(const t of targets){
  const k=rowKey('数据修正',t.cells),edit=edits.get(k),prev=edit?.cells,api=Number(t.cells[6]);
  const locked=!!t.locked||counts.get(k)!==1;
  const effective=prev&&!locked?Number(prev[9]):api;
  const state=locked?(counts.get(k)!==1?'编号重复':'需重新同步'):!prev?'原始':api===effective?'平台已一致':api===prev[6]?'已修正':'平台变更';
  if(locked||state==='平台变更')totals.conflicts++;
  if(prev&&!locked){t.apply(effective);totals.adjusted++}
  edits.delete(k);
  facts.push({key:k,cells:[...t.cells,effective,null,null,null],state,locked,category:t.category,via:t.via,originalName:t.originalName,label:t.label,by:edit?.by||'',at:edit?.at||''});
 }
 for(const [key,edit] of edits){
  totals.conflicts++;
  facts.push({key,cells:[...edit.cells.slice(0,6),null,null,null,null,null],state:'未找到原记录',locked:true,
   label:'上次修正为 '+edit.cells[9],by:edit.by,at:edit.at});
 }
 for(const calc of finish)calc();
 for(const k of ['sales','fees','ads','costCny','unassigned'] as const)totals[k]=money(totals[k]);
 return {days,financeSources,facts,totals,products:[...products.values()],expenses:[...expenses.values()]};
}

export function plan(rows:SheetRow[],current:RecordRow[],facts:Fact[],stores:Set<string>,start:string,end:string,by:string,at:string,replace=false){
 if(!Array.isArray(rows)||!rows.length||rows.length>2000)throw Error('每批请提交 1 至 2000 行');
 if(replace&&(!rows.some(r=>r.tab==='产品参数')||!rows.some(r=>r.tab==='费用映射')||rows.some(r=>r.tab==='数据修正')))
  throw Error('整本切换只接受产品参数和费用映射，两表都须有数据');
 const live=new Map(facts.map(f=>[f.key,f])),seen=new Set<string>();
 const map=new Map(current.map(r=>[rowKey(r.tab,r.cells),r]));
 const changes:Change[]=[];
 for(const row of rows){
  const c=validateRow(row,stores),{tab,line}=row,key=rowKey(tab,c),before=map.get(key)??null;
  const fail=(msg:string)=>{throw Error(tab+' 第 '+line+' 行，'+msg)};
  if(seen.has(key))fail('同批出现重复记录');
  seen.add(key);
  if(tab==='数据修正'){
   if(String(c[1])<start||String(c[1])>end)fail('业务日期超出当前查询范围');
   const fact=live.get(key);
   if(!fact||fact.locked)throw Error('第 '+line+' 行，未找到唯一可修正的原始记录');
   if(c[6]!==fact.cells[6]||c[7]!==fact.cells[7])fail('API 原值或当前值已变更，请重新导出');
   if(c[8]==='恢复'&&before?.cells[8]!=='修正')fail('没有待恢复的修正');
   if(c[8]==='修正'&&c[7]===c[9]&&fact.state!=='平台变更')continue;
  }
  if(before&&JSON.stringify(c)===JSON.stringify(before.cells))continue;
  const after={tab,cells:c,by,at};map.set(key,after);
  changes.push({key,before,after});
 }
 if(!replace&&!changes.length)throw Error('没有需要保存的变化');
 const retired:RecordRow[]=[];
 if(replace)for(const [key,row] of map){
  if(row.tab==='数据修正'||seen.has(key))continue;
  retired.push(row);map.delete(key);
 }
 return {records:[...map.values()],changes,retired};
}
