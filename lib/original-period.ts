import type {Workbook,CellValue,Worksheet} from 'exceljs';
import type {RecordRow} from './lite-master';
import {storeNameKey} from './lite-shops.ts';
import {feeMatcher} from './fee-rules.ts';
import {periodLedger} from './period-accounting.ts';

function cell(v:CellValue):string|number{
 if(v==null)return '';
 if(typeof v==='string'||typeof v==='number')return v;
 if(v instanceof Date)return v.getTime()/86400000+25569;
 if(typeof v==='object'&&'richText' in v)return v.richText.map(t=>t.text).join('');
 if(typeof v==='object'&&('formula' in v||'sharedFormula' in v)){
  if(v.result==null)return '';
  return cell(v.result);
 }
 throw Error('原表含错误值或不支持的字段');
}
function table(book:Workbook,name:string,headers:Record<string,string>,header=1){
 const sheet=book.getWorksheet(name);
 if(!sheet)throw Error('原表缺少「'+name+'」');
 for(const [column,title] of Object.entries(headers)){
  if(cell(sheet.getCell(column+header).value)!==title)throw Error(name+' '+column+header+' 应为「'+title+'」');
 }
 return sheet;
}
function read(sheet:Worksheet,fields:string,skip=1){
 const columns=fields.split(' ');
 const rows:Record<string,string|number>[]=[];
 sheet.eachRow((r,i)=>{
  if(i<=skip)return;
  const row:Record<string,string|number>={};
  for(const c of columns)row[c]=cell(r.getCell(c).value);
  if(columns.some(c=>row[c]!==''))rows.push(row);
 });
 return rows;
}
function num(n:unknown){
 if(n===''||n==null)return 0;
 if(!Number.isFinite(Number(n)))throw Error('原表金额或日期格式不正确');
 return Number(n);
}
function day(serial:number){return new Date((Math.floor(serial)-25569)*86400000).toISOString().slice(0,10)}
function promotion(tool:unknown,position:unknown,value:unknown){
 return tool==='按订单付费：所选的商品'||tool==='按点击付费'&&(position==='搜索'||position==='搜索与推荐')?num(value):0;
}

// Read raw columns locally. Weekly and monthly advertising are alternative views of the same spend.
export function originalPeriod(book:Workbook,rules:RecordRow[],start:string,end:string){
 const ranges=read(table(book,'期间汇率',{B:'类型',C:'期间',D:'开始日',E:'结束日'}),'B C D E');
 const found=ranges.filter(r=>day(num(r.D))===start&&day(num(r.E))===end);
 if(found.length!==1||!['周','月'].includes(String(found[0].B)))throw Error('请选择原表「期间汇率」中的一个完整周或月，日期须与开始日和结束日一致');
 const range=found[0],week=range.B==='周';
 const within=(v:unknown)=>num(v)>=num(range.D)&&num(v)<num(range.E)+1;
 const bySku=new Map<string,string>(),match=feeMatcher(rules),period=periodLedger();
 for(const g of read(table(book,'商品档案',{A:'SKU',F:'店铺'}),'A F')){
  if(!g.A)continue;
  const sku=String(g.A),store=storeNameKey(String(g.F));
  if(!store||bySku.has(sku))throw Error('原表商品档案缺店名或 SKU 重复，无法核对分摊');
  bySku.set(sku,store);period.register(store,sku);
 }
 const storeOf=(sku:unknown)=>bySku.get(String(sku))??'';
 for(const r of read(table(book,'订单详情',{E:'日期',N:'发货的金额',Q:'SKU'}),'E N Q')){
  if(r.Q&&!r.E)throw Error('订单缺日期，请先用 Excel 重算并保存');
  if(within(r.E))period.sale(storeOf(r.Q),String(r.Q),num(r.N));
 }
 const eco=table(book,'经济状况',{Y:'店铺',AA:'计费日期',AC:'原始计费类型',AE:'SKU',AG:'数量',AH:'卖家售价',AO:'总计金额（卢布）'});
 for(const r of read(eco,'Y AA AC AE AG AH AO')){
  if(r.AC&&!r.AA)throw Error('流水缺计费日期');
  if(!within(r.AA))continue;
  const date=day(num(r.AA)),{rule}=match(date)('',String(r.AC));
  period.charge({store:storeNameKey(String(r.Y)),day:date,sku:String(r.AE),rule,amount:num(r.AO),
   qty:r.AG===''?undefined:num(r.AG),price:r.AH===''?undefined:num(r.AH)});
 }
 for(const r of read(table(book,'超时存储费',{F:'日期',G:'SKU',Q:'刊登费用（计费金额）'}),'F G Q')){
  if(within(r.F))period.detail(storeOf(r.G),String(r.G),'仓储费',num(r.Q));
 }
 const ad=table(book,'推广分析',{A:'业务周',G:'SKU',I:'工具',J:'投放位置',L:'花费',Z:'业务年',AC:'月初',AI:'SKU',AK:'推广类型',AL:'位置',AN:'花费',BG:'处理日',BK:'SKU',BT:'费用'},2);
 for(const r of read(ad,'A G I J L Z AC AI AK AL AN BG BK BT',2)){
  const cost=week?r.A===range.C&&num(r.Z)===Number(end.slice(0,4))?promotion(r.I,r.J,r.L):0
   :r.AC===range.C?promotion(r.AK,r.AL,r.AN):0;
  const sku=String(week?r.G:r.AI);
  if(cost)period.detail(storeOf(sku),sku,'推广费',cost);
  if(within(r.BG)&&num(r.BT))period.detail(storeOf(r.BK),String(r.BK),'推广费',num(r.BT));
 }
 return period.result();
}
