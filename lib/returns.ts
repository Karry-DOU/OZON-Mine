export type ReportKind = 'returns' | 'removals';
export type Category = '已运出' | '待处理' | '已销毁' | '待核实' | '退货记录';
export type ReportRow = {
  productName?:string; returnType?:string;
  number:string; offer:string; sku:string; quantity:number|null; time:string;
  original:string; boxStatus:string; category:Category; box:string;
  barcode:string; stock:string; delivery:string; given:string; disposal:string;
  posting:string; reason:string; rawReason:string; returnBarcode:string; customerNote:string;
  statusCode:string; statusLabel:string; storeId:string; storeName:string; review:string;
};
export type ReportPage = {rows:ReportRow[]; next:string|null};
type Raw = Record<string,unknown>;

function record(value:unknown):Raw {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Ozon 报表格式发生变化');
  return value as Raw;
}
function field(value:unknown):string {
  if(typeof value==='string') return value;
  if(typeof value==='number' && Number.isSafeInteger(value)) return String(value);
  return '';
}
function quantity(value:unknown) {
  const s=field(value);
  return /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : null;
}

const destroyed = new Set(['Утилизирована','Утилизирован','Утилизировано']);
const pending = new Set(['Готов к выдаче','Готова к выдаче','В процессе утилизации','На сборке','Собрана складом']);
const shipped = new Set(['Получена','В пути']);
const outboundOrder = new Set(['В пути','Завершено','Завершена']);
function classify(r:ReportRow):Category {
  const box=r.boxStatus.trim(), order=r.original.trim();
  if (destroyed.has(box)) return '已销毁';
  if (destroyed.has(order)) return shipped.has(box)?'待核实':'已销毁';
  if (pending.has(box)) return '待处理';
  if (shipped.has(box) && outboundOrder.has(order) && r.number && r.box && r.sku && r.quantity!==null &&
      !r.disposal && !/утилизац/i.test(r.delivery)) return '已运出';
  if (!box && pending.has(order)) return '待处理';
  return '待核实';
}
function normalize(kind:ReportKind,value:unknown):ReportRow {
  const raw=record(value);
  const common={number:'',offer:'',sku:'',quantity:null,time:'',original:'',boxStatus:'',category:'待核实' as Category,
    box:'',barcode:'',stock:'',delivery:'',given:'',disposal:'',posting:'',reason:'',
    rawReason:'',returnBarcode:'',customerNote:'',statusCode:'',statusLabel:'',storeId:'',storeName:'',review:''};
  if(kind==='returns'){
    const product=record(raw.product??{}), status=record(record(raw.visual??{}).status??{});
    const logistic=record(raw.logistic??{}), extra=record(raw.additional_info??{});
    const rawReason=field(raw.return_reason_name);
    const returnType=[field(raw.type),field(raw.return_type)].find(value=>value.trim());
    const reason=[field(raw.detailed_return_reason),rawReason].find(text=>text.trim()&&
      !/^(?:客户退货|买家退货|возврат (?:покупателя|клиента|от (?:клиента|покупателя))|customer return)$/iu.test(text.trim()))??'';
    return {...common,...(returnType?{returnType}:{}),number:field(raw.id),offer:field(product.offer_id),sku:field(product.sku),productName:field(product.name),quantity:quantity(product.quantity),
      returnBarcode:field(logistic.barcode)||field(raw.return_barcode),
      box:field(logistic.box_number)||field(raw.box_number)||field(logistic.box_id)||field(raw.box_id),
      customerNote:field(raw.customer_comment)||field(raw.client_comment)||field(raw.buyer_comment)||
        field(extra.customer_comment)||field(extra.client_comment)||field(extra.buyer_comment),
      statusCode:field(status.sys_name)||field(status.id),statusLabel:field(status.display_name),
      time:field(logistic.return_date),original:[field(status.sys_name),field(status.display_name),field(status.id)].filter(Boolean).join(' / '),
      posting:field(raw.posting_number),category:'退货记录',reason,rawReason};
  }
  const row:ReportRow={...common,number:field(raw.return_id),offer:field(raw.offer_id),sku:field(raw.sku),productName:field(raw.product_name),
    quantity:quantity(raw.quantity_for_return),time:field(raw.return_created_at),original:field(raw.return_state),boxStatus:field(raw.box_state),
    box:field(raw.box_id)||field(raw.box_barcode),barcode:field(raw.barcode),stock:field(raw.stock_type),
    delivery:field(raw.delivery_type),given:field(raw.given_out_date),disposal:field(raw.utilization_date)};
  row.category=classify(row);
  return row;
}
export function decodeReportPage(kind:ReportKind,raw:unknown):ReportPage {
  const data=record(raw);
  const entries=kind==='returns'?data.returns:data.returns_summary_report_rows;
  if(!Array.isArray(entries))throw new Error('Ozon 未返回报表明细，无法确认完整性');
  const rows=entries.map(entry=>normalize(kind,entry));
  if(kind==='returns'){
    if(typeof data.has_next!=='boolean')throw new Error('退货分页标记缺失');
    if(!data.has_next)return {rows,next:null};
    const next=rows.at(-1)?.number;
    if(!next||!/^\d+$/.test(next))throw new Error('退货续页缺少有效单号');
    return {rows,next};
  }
  if(!rows.length)return {rows,next:null};
  if(typeof data.last_id!=='string')throw new Error('移出报表缺少分页标记');
  return {rows,next:data.last_id||null};
}
export function reportBody(kind:ReportKind,from:string,to:string,cursor:string) {
  const valid=(d:string)=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
  if(!valid(from)||!valid(to)||from>to||Date.parse(to)-Date.parse(from)>89*86400000)throw new Error('请选择最多 90 天的有效日期');
  if(kind==='returns'){
    if(cursor&&(!/^\d+$/.test(cursor)||!Number.isSafeInteger(Number(cursor))))throw new Error('退货游标无效');
    return {filter:{logistic_return_date:{time_from:from+'T00:00:00+03:00',time_to:to+'T23:59:59.999999999+03:00'}},limit:100,last_id:Number(cursor||0)};
  }
  return {date_from:from,date_to:to,limit:100,last_id:cursor};
}

export async function fullReport(kind:ReportKind,load:(cursor:string)=>Promise<ReportPage>):Promise<ReportRow[]> {
  const seen=new Set<string>();
  const groups=new Map<string, Map<string,ReportRow>>();
  let cursor='';
  for(;;){
    if(seen.has(cursor))throw new Error('Ozon 返回重复游标，请重新读取完整报表');
    seen.add(cursor);
    const {rows,next}=await load(cursor);
    for(const row of rows){
      const signature=JSON.stringify(row);
      const key=kind==='returns'&&row.number?JSON.stringify([row.number,row.sku]):
        row.number&&row.box&&row.sku?JSON.stringify([row.number,row.box,row.sku]):signature;
      const variants=groups.get(key)??new Map<string,ReportRow>();
      variants.set(signature,row);
      groups.set(key,variants);
    }
    if(next===null)break;
    cursor=next;
  }
  return [...groups.values()].flatMap(variants=>[...variants.values()].map(row=>
    variants.size>1?{...row,category:'待核实' as const,review:'同一业务明细返回多个版本'}:row));
}

export function shippedUnits(rows:ReportRow[]) {
  return rows.reduce((sum,row)=>sum+(row.category==='已运出'?row.quantity??0:0),0);
}
