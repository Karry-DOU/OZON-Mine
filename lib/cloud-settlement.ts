import type {Line} from './cloud-source';
import type {FinanceSource,productIndex} from './lite-master';
import {cents} from './order-finance.ts';

// Keep this order in sync with the native "SKU 支出明细" table and the Excel export.
const columns=['入库费','退仓费','仓储费','店铺服务费','推广费','赔偿费','尾程费','收单费','平台费','取消/退款费','其他费用','额外损失'];
const categories=new Map(Object.entries({
 平台费用:'平台费',物流费用:'尾程费',退货费用:'取消/退款费',仓储费用:'仓储费',推广费用:'推广费',入库费用:'入库费',
 赔偿与调整:'赔偿费',罚款:'额外损失',店铺服务:'店铺服务费',其他:'其他费用',佣金相关:'平台费',平台佣金:'平台费'
}));
const defaults=new Map(Object.entries({
 1:'收单费',2:'退仓费',4:'推广费',6:'取消/退款费',8:'赔偿费',9:'取消/退款费',10:'赔偿费',11:'平台费',
 28:'尾程费',31:'推广费',32:'尾程费',39:'入库费',40:'取消/退款费',41:'推广费',46:'仓储费',60:'仓储费',
 69:'平台费',70:'推广费',78:'仓储费',87:'推广费',92:'额外损失'
}));

function expense(source:FinanceSource){
 const {rule,code,label}=source;
 const group=String(rule?.[2]||'待分类'),method=rule?.[4];
 if(group==='结算相关'||method==='仅核对'||method==='结算销售')return null;
 const sub=String(rule?.[3]??'').split('-')[0];
 const subject=columns.includes(sub)?sub:categories.get(sub);
 const column=subject||categories.get(group)||defaults.get(code)||(label==='配送服务合计'?'尾程费':'其他费用');
 const name=group==='待分类'?'待分类 · '+String(rule?.[1]||label):subject||group;
 return {name,column,unmapped:group==='待分类'};
}

function checked(value:number){
 if(!Number.isSafeInteger(value))throw Error('云端报表金额超出安全范围');
 return value;
}
function amount(row:Line,col:number){
 const value=row[col];
 if(typeof value!=='number'||!Number.isFinite(value))throw Error('云端明细金额缺失或格式异常，请核对 '+row[0]);
 return cents(value);
}
function add(map:Map<string,number>,key:string,value:number){
 map.set(key,checked((map.get(key)??0)+value));
}
const rub=(v:number)=>checked(v)/100;
function convertedCost(cnyMinor:number,units:number,rate:number){
 // Rates are RUB per CNY, with up to eight decimals in the rate editor.
 // Round once per settlement line, using the same magnitude for a reversal.
 const scaled=BigInt(rate.toFixed(8).replace('.',''));
 const value=BigInt(checked(cnyMinor))*BigInt(Math.abs(units))*scaled;
 return checked(Math.sign(units)*Number((value+BigInt(50000000))/BigInt(100000000)));
}
type Inputs={
 finance:Line[];orders:Line[];sources:Map<Line,FinanceSource>;product:ReturnType<typeof productIndex>;
 dates:Set<string>;rates:Record<string,number>;
};

// Input rows have already passed the report's store/product filters and projectDays corrections.
export function cloudSettlement({finance,orders,sources,product,dates,rates}:Inputs){
 const quotes=[...dates].sort().filter(day=>Number.isFinite(rates[day])&&rates[day]>0);
 const quoteThrough=quotes.at(-1)??null;
 const quoteMean=quotes.length?quotes.reduce((n,day)=>n+rates[day],0)/quotes.length:null;
 const problems:Line[]=[],skuRows:Line[]=[],expenseRows:Line[]=[];
 const subjects=new Map<string,number>();
 const blank=()=>({units:0,sales:0,quantity:0,settled:0,rev:0,cost:0,fees:0,missingQty:false,missingCost:false,feesByColumn:new Map<string,number>()});
 const items=new Map<string,ReturnType<typeof blank>&{shop:string;sku:string;name:string}>();
 function item(row:Line){
  const shop=String(row[1]),sku=String(row[2]??''),key=JSON.stringify([shop,sku]);
  const result=items.get(key)??{shop,sku,name:'',...blank()};
  if(!result.name)result.name=String(row[3]||(sku?'':'店铺级费用'));
  items.set(key,result);
  return result;
 }
 for(const row of orders){
  const result=item(row);
  result.units+=Number(row[7]);result.sales=checked(result.sales+amount(row,8));
 }
 let revenue=0,salesCount=0,unresolved=0,unmapped=0,shopFees=0;
 for(const row of finance){
  const source=sources.get(row);
  if(!source)throw Error('无法定位计费流水来源');
  const {label,units,storeId}=source,day=String(row[0]),value=amount(row,7);
  if(label==='未拆分流水 · 待核实'){
   unresolved++;
   problems.push([row[1],'计费',row[9],row[2],source.issue||'未拆分流水 · 历史分片缺少拆分原因',row[7],label]);
   continue;
  }
  if(label==='销售入账'||label==='销售冲回'){
   const result=item(row);
   salesCount++;result.settled++;
   revenue=checked(revenue+value);result.rev=checked(result.rev+value);
   // A posting may settle in a different period or be reversed. Order counts are not settlement quantities.
   if(units==null||!Number.isSafeInteger(units)||!units){
    result.missingQty=true;continue;
   }
   result.quantity+=units;
   const params=product(day,storeId,result.sku),rate=rates[day];
   const costs=params?.slice(8,11);
   if(!costs||costs.length!==3||!costs.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)||!Number.isFinite(rate)||rate<=0){
    result.missingCost=true;continue;
   }
   const cny=costs.reduce<number>((sum,value)=>sum+cents(value),0);
   result.cost=checked(result.cost+convertedCost(cny,units,rate));
   continue;
  }
  const fee=expense(source);
  if(!fee)continue;
  const result=item(row);
  if(!result.sku)shopFees++;
  if(fee.unmapped)unmapped++;
  // A signed Ozon debit is an expense. No second charge from the Performance report.
  add(subjects,fee.name,-value);add(result.feesByColumn,fee.column,-value);
  result.fees=checked(result.fees-value);
 }
 // The ring draws one arc per positive *net subject*, never per transaction.
 const sorted=[...subjects].sort((a,b)=>b[1]-a[1]);
 const positive=sorted.reduce((n,[,v])=>n+Math.max(0,v),0);
 const credit=sorted.reduce((n,[,v])=>n+Math.min(0,v),0);
 const net=checked(positive+credit);
 const lines=sorted.map(([name,value]):[string,number]=>[name,rub(value)]);
 const expenses=dates.size&&(lines.length||salesCount&&!unresolved)?{lines,positive:rub(positive),credit:rub(credit),net:rub(net)}:null;
 let totalCost=0,missingQty=0,missingCost=0;
 for(const r of items.values()){
  const id=[r.shop,r.sku,r.name];
  if(r.missingQty)missingQty++;
  if(r.missingCost)missingCost++;
  const qty=r.settled&&!r.missingQty?r.quantity:null;
  const cost=qty!==null&&!r.missingCost?rub(r.cost):null;
  if(cost!==null)totalCost=checked(totalCost+r.cost);
  const profit=cost===null||unresolved?null:rub(r.rev-r.fees-r.cost);
  skuRows.push([...id,r.units,rub(r.sales),qty,r.settled?rub(r.rev):null,cost,rub(r.fees),profit]);
  if(r.settled||r.feesByColumn.size)expenseRows.push([...id,cost,...columns.map(c=>rub(r.feesByColumn.get(c)??0))]);
 }
 const rev=salesCount?rub(revenue):null;
 const profit=rev===null||unresolved||missingQty||missingCost||quotes.length!==dates.size?null:rub(revenue-net-totalCost);
 const margin=profit!==null&&rev!==null&&rev!==0?profit/rev:null;
 const notes=[
  unresolved&&'含 '+unresolved+' 条未拆分流水待核实，未计入结算及支出',
  unmapped&&unmapped+' 条费用待分类，已计入净支出',
  shopFees&&shopFees+' 条店铺级费用单列',
  missingQty&&missingQty+' 个 SKU 缺结算件数',
  missingCost&&missingCost+' 个 SKU 缺成本或计费日汇率',
  quotes.length<dates.size&&'汇率覆盖 '+quotes.length+'/'+dates.size+' 个已同步日'
 ].filter(Boolean);
 return {rev,expenses,profit,margin,quoteThrough,quoteMean,problems,skuRows,expenseRows,notes};
}
