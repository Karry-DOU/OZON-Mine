export const supplyStates={
  DATA_FILLING:'填写中',READY_TO_SUPPLY:'待送仓',ACCEPTED_AT_SUPPLY_WAREHOUSE:'交货仓已接收',
  IN_TRANSIT_TO_STORAGE_WAREHOUSE:'转运至存储仓',ACCEPTANCE_AT_STORAGE_WAREHOUSE:'存储仓验收中',
  REPORTS_CONFIRMATION_WAITING:'待确认验收报告',REPORT_REJECTED:'验收报告有异议',COMPLETED:'已完成',
  REJECTED_AT_SUPPLY_WAREHOUSE:'交货仓拒收',CANCELLED:'已取消',OVERDUE:'已逾期',
};
export const supplyStatus=(value:string)=>Object.hasOwn(supplyStates,value)?supplyStates[value as keyof typeof supplyStates]:value;
export type Supply={id:string;state:string;bundle:string;clusterId:string;warehouse:string};
export type SupplyOrder={id:string;number:string;state:string;created:string;updated:string;slot:string;supplies:Supply[]};
export type SupplyItem={sku:string;offer:string;quantity:number};
export type SupplyPage={
 order_ids:unknown[];last_id?:string;has_next:boolean;total_count?:number;
 orders:{order_id:unknown;order_number:unknown;state:string;created_date?:string;state_updated_date?:string;timeslot?:{timeslot?:{from:string}};
 supplies:{supply_id:unknown;state:string;bundle_id?:unknown;macrolocal_cluster_id?:unknown;storage_warehouse?:{name:string}}[]}[];
 items:{sku:string;quantity:number;offer_id:string;sources?:{sku:string}[]}[];
};
type Request=(path:string,body:object)=>Promise<SupplyPage>;
function identifier(v:unknown){
  if(typeof v==='number'&&!Number.isSafeInteger(v))throw Error('供货编号超过安全精度');
  if((typeof v!=='string'&&typeof v!=='number')||!String(v).trim())throw Error('供货数据缺少有效编号');
  return String(v);
}
export async function supplyPage(request:Request,after:string,lookup?:(ids:string[])=>Promise<Set<string>>){
  const list=await request('/v3/supply-order/list',{filter:{states:Object.keys(supplyStates)},limit:50,sort_by:'ORDER_CREATION',sort_dir:'DESC',...(after?{last_id:after}:{})});
  if(!Array.isArray(list.order_ids))throw Error('供货列表缺少 order_ids');
  const ids=[...new Set<string>(list.order_ids.map(identifier))];
  if(!ids.length)return {orders:[] as SupplyOrder[],next:''};
  const next=String(list.last_id??'');
  if(next&&next===after)throw Error('供货列表游标重复');
  const archived=await lookup?.(ids)??new Set<string>();
  const active=ids.filter(id=>!archived.has(id));
  const details=active.length?await request('/v3/supply-order/get',{order_ids:active}):{orders:[]};
  if(!Array.isArray(details.orders))throw Error('供货详情缺少 orders');
  const orders:SupplyOrder[]=details.orders.map((o)=>{
    if(!Array.isArray(o.supplies)||!o.state)throw Error('供货单缺少分仓明细或状态');
    return {id:identifier(o.order_id),number:identifier(o.order_number),state:String(o.state),created:String(o.created_date??''),updated:String(o.state_updated_date??''),slot:String(o.timeslot?.timeslot?.from??''),supplies:o.supplies.map((s)=>({
      id:identifier(s.supply_id),state:String(s.state||o.state),bundle:String(s.bundle_id??''),clusterId:String(s.macrolocal_cluster_id??''),warehouse:String(s.storage_warehouse?.name??''),
    }))};
  });
  if(orders.length!==active.length||active.some(id=>!orders.some(o=>o.id===id)))throw Error('供货单详情未返回全部请求单据，可重试同步');
  return {orders,next};
}
export async function supplyBundle(request:Request,bundle:string,verified=new Map<string,string>()):Promise<SupplyItem[]>{
  let after='';
  const seen=new Set<string>(),bySku=new Map<string,SupplyItem>();
  let count=0;
  for(;;){
    const page=await request('/v1/supply-order/bundle',{bundle_ids:[bundle],limit:100,...(after?{last_id:after}:{})});
    if(!Array.isArray(page.items)||typeof page.has_next!=='boolean')throw Error('商品包接口返回的明细或分页标记缺失');
    for(const item of page.items){
      const sku=identifier(item.sku),qty=item.quantity;
      if(!/^\d+$/.test(sku)||!Number.isSafeInteger(qty)||qty<0)throw Error('供货商品缺少有效 SKU 或计划件数');
      const row=bySku.get(sku)??{sku,offer:'',quantity:0};
      row.offer ||= String(item.offer_id??'').trim();
      row.quantity+=qty;
      bySku.set(sku,row);
      count++;
    }
    if(!page.has_next){
      if(page.total_count!=null&&Number(page.total_count)!==count)throw Error('商品包行数与接口总数不一致，请重新同步');
      break;
    }
    after=String(page.last_id??'');
    if(!page.items.length||!after||seen.has(after))throw Error('供货商品分页异常');
    seen.add(after);
  }
  const skus=[...bySku.keys()].filter(sku=>!verified.has(sku));
  for(let start=0;start<skus.length;start+=1000){
    const result=await request('/v3/product/info/list',{sku:skus.slice(start,start+1000)});
    if(!Array.isArray(result.items))throw Error('商品详情接口缺少 items，无法核对卖家货号');
    for(const product of result.items){
      const offer=String(product.offer_id??'').trim();
      if(!offer)continue;
      for(const sku of [product.sku,...(product.sources??[]).map((source)=>source.sku)]){
        const row=bySku.get(String(sku));
        if(row)verified.set(row.sku,offer);
      }
    }
  }
  for(const row of bySku.values())row.offer=verified.get(row.sku)??row.offer;
  return [...bySku.values()];
}
