import type {Line} from './cloud-source';
import type {WindowData} from './lite-master';
import {lineCents} from './cloud-price.ts';
import {feeMatcher} from './fee-rules.ts';

export const methods=['按流水','店铺','同店分摊','推广分析','超时明细','仅核对','结算销售','退佣冲销'];
export type Charge={day:string;store:string;sku:string;amount:number;rule?:Line;qty?:number;price?:number};
const key=(store:string,sku:string)=>JSON.stringify([store,sku]);
const blank=()=>({sales:0,weight:0,shared:0,quantity:0,revenue:0,costs:new Map<string,number>()});
function add(map:Map<string,number>,category:string,value:number){
 map.set(category,(map.get(category)??0)+value);
}

// One period only. Keep full precision until display, with expenses positive and credits negative.
export function periodLedger(){
 const items=new Map<string,ReturnType<typeof blank>&{store:string;sku:string}>();
 const shops=new Map<string,{sales:number;count:number;pool:Map<string,number>}>();
 const issues=new Map<string,{store:string;sku:string;reason:string;count:number;amount:number}>();
 function flag(store:string,sku:string,reason:string,amount=0){
  const id=JSON.stringify([store,sku,reason]);
  const group=issues.get(id)??{store,sku,reason,count:0,amount:0};
  group.count++;group.amount+=amount;issues.set(id,group);
 }
 function register(store:string,sku:string){
  if(!store||!sku||items.has(key(store,sku)))return;
  const shop=shops.get(store)??{sales:0,count:0,pool:new Map<string,number>()};
  shop.count++;shops.set(store,shop);
  items.set(key(store,sku),{store,sku,...blank()});
 }
 function sale(store:string,sku:string,amount:number){
  const row=items.get(key(store,sku)),shop=shops.get(store);
  if(!row||!shop)return flag(store,sku,'销售缺少商品档案',amount);
  row.sales+=amount;shop.sales+=amount;
 }
 function detail(store:string,sku:string,category:'仓储费'|'推广费',amount:number){
  const row=items.get(key(store,sku));
  if(!row)return flag(store,sku,category+'明细缺少商品档案',amount);
  add(row.costs,category,amount);
 }
 function charge({day,store,sku,amount,rule,qty,price}:Charge){
  if(!rule)return flag(store,sku,'费用未匹配',amount);
  const method=rule[4],category=String(rule[3]||rule[2]).split('-')[0];
  // Independent reports replace these financial lines. Reconciliation rows never change SKU costs.
  if(method==='仅核对'||method==='推广分析'||method==='超时明细'||method==='店铺')return;
  if(!method)return flag(store,sku,'未指定归属',amount);
  if(method==='同店分摊'){
   if(sku)return flag(store,sku,'分摊项目带 SKU，按原表排除',amount);
   const shop=shops.get(store);
   if(!shop)return flag(store,sku,'无同店商品可分摊',amount);
   add(shop.pool,category,-amount);return;
  }
  const row=items.get(key(store,sku));
  if(!row)return flag(store,sku,'流水缺少对应商品',amount);
  if(method==='结算销售'||method==='退佣冲销'){
   if(qty==null)flag(store,sku,'缺原表数量');
   else row.quantity+=method==='结算销售'?qty:-qty;
   const revenue=day<'2026-12-01'?price:amount;
   if(revenue==null)flag(store,sku,'缺原表卖家售价');
   else row.revenue+=revenue;
   if(method==='结算销售')return;
  }
  add(row.costs,category,-amount);
 }
 function result(){
  const rows=Array.from(items.values(),item=>{
   const shop=shops.get(item.store)!;
   const weight=shop.sales===0?1/shop.count:item.sales/shop.sales;
   const costs=new Map(item.costs);
   let shared=0;
   for(const [name,value] of shop.pool){shared+=value*weight;add(costs,name,value*weight)}
   return {...item,weight,shared,costs:Object.fromEntries(costs)};
  });
  return {rows,issues:[...issues.values()]};
 }
 return {register,sale,charge,detail,flag,result};
}
export type PeriodReport=ReturnType<ReturnType<typeof periodLedger>['result']>;

// The synced view only consumes corrected facts. Native sales lack the original settlement columns.
export function syncedPeriod(data:WindowData){
 const period=periodLedger(),fee=feeMatcher(data.master);
 const active=new Set(data.facts.filter(f=>f.cells[4]!=='广告花费').map(f=>String(f.cells[0])));
 let cents=0;
 for(const {tab,cells:c} of data.master){
  if(tab==='产品参数'&&active.has(String(c[0]))&&String(c[2])<=data.end)period.register(String(c[0]),String(c[1]));
 }
 for(const [i,f] of data.facts.entries()){
  const [id,date,number,product,field,code,,value]=f.cells;
  if(typeof value!=='number')continue;
  const store=String(id),day=String(date),sku=String(product??'');
  if(field==='订单单价'){
   // projectDays emits the two facts for each line together, including duplicate posting numbers.
   const q=data.facts[i+1]?.cells;
   if(!q||q[4]!=='订单件数'||q[0]!==id||q[1]!==date||q[2]!==number||q[3]!==product||typeof q[7]!=='number'){
    period.flag(store,sku,'订单数量无法核对');continue;
   }
   const total=value&&q[7]?lineCents(value,q[7]):0;
   cents+=total;period.sale(store,sku,total/100);
  }else if(field==='费用金额'){
   const {rule}=fee(day)(String(code??''),f.originalName??'');
   period.charge({store,day,sku,amount:value,rule});
  }
 }
 if(cents!==Math.round(data.totals.sales*100))throw Error('订单合计无法与有效金额核对，暂停分摊');
 return period.result();
}
