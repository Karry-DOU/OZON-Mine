import {safeField,syncReason} from './cloud-diagnostics.ts';
import {russian} from './fee-rules.ts';
import {cents,type Charge,type Entry} from './order-finance.ts';

const labels:Record<number,string>={
  1:'收单手续费',2:'逆向配送',3:'品牌佣金',4:'品牌推广',5:'品牌专区',6:'取消订单',7:'公益捐赠',
  8:'索赔佣金',9:'客户退货',10:'赔偿',11:'佣金调整',12:'越库配送',13:'越库揽收',14:'质量指标扣费',
  15:'销毁处置',16:'送仓交接',17:'代理交接',18:'提前收款',19:'站外推广',20:'灵活结算',21:'仓配履约',
  22:'分期付款',23:'网站广告',24:'商品复制',25:'商品赔偿',26:'哈萨克斯坦分期',27:'正品标记',
  28:'最后一公里',29:'末端快递',30:'末端自提',31:'获客推广',32:'物流费',33:'营销服务',34:'商品标记',
  35:'审核服务',36:'订单预订',37:'数据服务',38:'包材费',39:'打包费',40:'部分退货',41:'点击广告',
  42:'揽收',43:'安排上门揽收',44:'快递揽收',45:'自提点退货接收',46:'仓储费',47:'评价积分',
  48:'返现积分',49:'返现推广',50:'会员邮件佣金',51:'会员费',52:'会员订阅',53:'退货准备',54:'推广费',
  55:'推送推广',56:'批量交接处理',57:'销售报表调整',58:'补货',59:'逆向物流',60:'退货仓储',
  61:'置顶评价',62:'rFBS 买家配送',63:'rFBS 境内代理',64:'rFBS 境内配送',65:'rFBS 便捷退货',
  66:'rFBS 跨境代理',67:'rFBS 跨境配送',68:'rFBS 服务',69:'销售佣金',70:'销售评价',71:'退回卖家',
  72:'抵销',73:'发货费',74:'星级会员',75:'模板广告',76:'库存保险',77:'入库费',78:'临时仓储',
  79:'临时仓储代理',80:'视频封面',81:'货量奖励',82:'体积重量处理',83:'品牌保证金',84:'商品包装',
  85:'商品封装',86:'独联体包装',87:'社交媒体广告',88:'线上下单到店自提',89:'审核违规罚款',
  90:'禁售品罚款',91:'假货罚款',92:'投诉罚款',93:'错误罚款',94:'发货延迟罚款',95:'客户评价',
  96:'加速收集评价',97:'包裹处理',98:'送至交接点',99:'国际物流差额',100:'跨境物流',101:'大件附加处理',
  102:'B2C 临时仓储',103:'B2C 销毁',104:'B2C 保险赔偿',105:'B2C 运输保险',106:'B2C 交接',
  107:'B2C 交接代理',108:'B2C 装箱',109:'B2C 包材',110:'B2C 快递转收',111:'B2C 送至交接点',
  112:'B2C 自提转收',113:'B2C 退货接收',114:'B2C 物流',115:'B2C 逆向物流',116:'首次评价',
  117:'扩充商品额度',118:'品牌认证',119:'客户聊天积分',120:'平台上门揽收',121:'揽收转收',
  122:'rFBS 跨境中介',123:'rFBS 跨境平台接入',124:'rFBS 买家运送',125:'分析基础版',126:'分析高级版',
  127:'分析增强版',128:'分析专业版',129:'分析费用调整',130:'展示广告',131:'微仓供货',132:'微仓拣货',
  133:'越库交接处理',134:'越库送至收货点',135:'越库合作方处理',136:'合作方退货准备',137:'退回卖家运费',
  138:'OGR 物流',139:'超时发货罚金',140:'跨境认证代理',141:'跨境认证服务',142:'快递转收',
  143:'退货快递转收',144:'B2C 快递代收',145:'B2C 退货快递转收',146:'货运快递转收',
  147:'预付余额',148:'账户间抵销',149:'B2C 平台上门揽收',150:'B2C 揽收转收',151:'服务折扣调整',
  152:'安全标签核验',153:'自动订单处理',154:'服务折扣结算调整'
};
type Money={currency:string;amount:unknown};
type Fee={type_id?:number;accrued:Money;description?:string;type_name?:string;name?:string};
type FeeGroup=Partial<Fee>&{sku?:unknown;fees?:Fee[]};
type Commission=Partial<Record<'sale_amount'|'seller_price'|'commission'|'sale_commission'|'sale_price'|'coinvestment'|'bonus',Money|null>>;
type Accrual={accrual_id:string|number;unit_number?:string;total_amount:Money;non_item_fee?:Fee;
 posting?:{products:{sku:unknown;quantity?:number|string;commission?:Commission;delivery?:{services?:Fee[];total_accrued?:Money|null}}[]};
 item_fees?:{fees:FeeGroup[]};container_fees?:{fees:FeeGroup[]}};
export type AccrualPage={accruals:Accrual[];last_id?:string};
export function decodeAccrual(a:Accrual,day:string):Entry{
  const id=a?.accrual_id;
  const invalid=(field:string,reason:string)=>new Error('accrual_id='+String(safeField(id)||'未知')+' · '+field+' · '+reason);
  if(!(typeof id==='string'&&id.trim()||typeof id==='number'&&Number.isSafeInteger(id)&&id>0))
    throw invalid('accrual_id','Ozon 未提供可靠的流水编号');
  const normalize=(value:unknown)=>typeof value==='string'?value.trim().toUpperCase():'';
  const currency=normalize(a.total_amount?.currency);
  if(!/^[A-Z]{3}$/.test(currency))throw invalid('total_amount.currency','币种缺失或格式异常');
  function parse(value:Money|null|undefined,field:string){
    if(!value)throw invalid(field+'.amount','金额缺失');
    if(normalize(value.currency)!==currency)throw invalid(field+'.currency','费用与计费币种不一致');
    try{return cents(value.amount)}
    catch(error){throw invalid(field+'.amount',syncReason(error))}
  }
  function list<T>(rows:T[]|undefined,field:string):T[]{
    if(rows==null)return [];
    if(!Array.isArray(rows))throw invalid(field,'应为明细列表');
    const bad=rows.findIndex(row=>!row||typeof row!=='object'||Array.isArray(row));
    if(bad!==-1)throw invalid(field+'['+bad+']','明细格式异常');
    return rows;
  }
  const total=parse(a.total_amount,'total_amount'),charges:Charge[]=[];
  const partners:Charge[]=[];
  const checks:string[]=[];
  const sum=(lines:Charge[])=>lines.reduce((s,c)=>s+BigInt(c.amount),BigInt(0));
  function add(name:string,amount:number,sku:unknown,code?:string,originalName?:string,settledUnits?:number){
    if(amount||name==='销售入账')charges.push({name,amount,...(settledUnits!=null?{settledUnits}:{}),...(originalName?{originalName}:{}),...(code?{code}:{}),sku:String(sku??'')});
  }
  function fee(f:Partial<Fee>,field:string,sku?:unknown){
    const amount=parse(f?.accrued,field+'.accrued');
    const code=Number.isSafeInteger(Number(f.type_id))&&Number(f.type_id)>0?String(f.type_id):'';
    const original=russian(f.description)||russian(f.type_name)||russian(f.name);
    add(labels[Number(code)]||('Ozon 费用 #'+(code||'未知')),amount,sku,code,original);
  }
  for(const [i,product] of list(a.posting?.products,'posting.products').entries()){
    const path='posting.products['+i+']',c=product.commission;
    if(c){
      // Buyer prices, bonus points and the list commission never supplement realized amounts.
      const sale=c.sale_amount!=null?'sale_amount':'seller_price';
      const commission=c.commission!=null?'commission':'sale_commission';
      if(c[sale]!=null){
        const amount=parse(c[sale],path+'.commission.'+sale);
        const q=typeof product.quantity==='string'&&/^-?\d+$/.test(product.quantity)?Number(product.quantity):product.quantity;
        const units=typeof q==='number'&&Number.isSafeInteger(q)&&q!==0&&amount!==0?Math.sign(amount)*Math.abs(q):undefined;
        add(amount<0?'销售冲回':'销售入账',amount,product.sku,undefined,undefined,units);
      }
      if(c[commission]!=null)add('销售佣金',parse(c[commission],path+'.commission.'+commission),product.sku,'69');
      if(c.sale_amount!=null&&c.coinvestment!=null){
        const amount=parse(c.coinvestment,path+'.commission.coinvestment');
        if(amount)partners.push({name:'合作伙伴计划',amount,sku:String(product.sku??'')});
      }
    }
    const services=list(product.delivery?.services,path+'.delivery.services');
    const delivery=product.delivery?.total_accrued;
    const before=charges.length;
    services.forEach((f,j)=>fee(f,path+'.delivery.services['+j+']',product.sku));
    if(delivery!=null){
      const subtotal=parse(delivery,path+'.delivery.total_accrued');
      // A subtotal can replace absent detail, never supplement it.
      if(!services.length)add('配送服务合计',subtotal,product.sku);
      else if(sum(charges.slice(before))!==BigInt(subtotal))checks.push(path+'.delivery.services 与 total_accrued 不符');
    }
  }
  function groups(rows:FeeGroup[]|undefined,field:string){
    for(const [i,group] of list(rows,field).entries()){
      const path=field+'['+i+']',parts=list(group.fees,path+'.fees');
      if(!parts.length){
        if(group.accrued!=null||group.type_id!=null)fee(group,path,group.sku);
        continue;
      }
      const before=charges.length;
      parts.forEach((f,j)=>fee(f,path+'.fees['+j+']',group.sku));
      if(group.accrued!=null&&sum(charges.slice(before))!==BigInt(parse(group.accrued,path+'.accrued')))
        checks.push(path+'.fees 与 accrued 不符');
    }
  }
  groups(a.item_fees?.fees,'item_fees.fees');
  if(a.non_item_fee)fee(a.non_item_fee,'non_item_fee');
  groups(a.container_fees?.fees,'container_fees.fees');
  let difference=BigInt(total)-sum(charges);
  // Only the complete set of explicit partner amounts may reconcile a posting.
  // Never pick a subset, infer a charge from a remainder, or duplicate a named service.
  if(difference!==BigInt(0)&&partners.length&&!checks.length){
    const partnerTotal=sum(partners);
    if(charges.some(c=>c.originalName==='Программы партнёров'))checks.push('合作伙伴计划已有费用明细，未重复计入');
    else if(difference===partnerTotal){
      charges.push(...partners);
      difference=BigInt(0);
    }else checks.push('commission.coinvestment 合计与差额不符');
  }
  if(difference!==BigInt(0)){
    if(!charges.length)checks.push('未找到有效的销售、配送或费用明细');
    checks.push('total_amount 与已解析明细相差 '+difference+(currency==='RUB'?' 戈比':' 个最小货币单位'));
  }
  const unresolved=checks.length>0;
  if(unresolved){
    // Retain item identities without allocating unexplained money across products.
    const products=[...(a.posting?.products??[]),...(a.item_fees?.fees??[]),...(a.container_fees?.fees??[])];
    const relatedSkus=[...new Set(products.map(p=>String(p?.sku??'').trim()).filter(Boolean))];
    return {serial:String(a.accrual_id),id:String(a.unit_number??'').trim(),currency,total,day,unresolved,relatedSkus,unresolvedReason:checks.join('；'),
      charges:[{name:'未拆分流水 · 待核实',amount:total,sku:relatedSkus.length===1?relatedSkus[0]:''}]};
  }
  return {serial:String(a.accrual_id),id:String(a.unit_number??'').trim(),currency,total,day,charges,unresolved};
}

export async function readAccrualDay(day:string,fetchPage:(cursor:string)=>Promise<AccrualPage>){
  const seen=new Set<string>(),rows=new Map<string,Entry>();
  let cursor='';
  do{
    if(seen.has(cursor)||seen.size>=200)throw new Error('计费分页异常，未采用不完整数据');
    seen.add(cursor);
    const data=await fetchPage(cursor);
    if(!Array.isArray(data?.accruals))throw new Error('计费响应缺少 accruals，未覆盖原数据');
    for(const a of data.accruals){
      const row=decodeAccrual(a,day);
      const prev=rows.get(row.serial);
      if(prev&&JSON.stringify(prev)!==JSON.stringify(row))throw new Error('accrual_id='+safeField(row.serial)+' · 相同流水存在冲突，需重新核对');
      rows.set(row.serial,row);
    }
    cursor=String(data.last_id??'');
    if(!data.accruals.length&&cursor)throw new Error('计费分页返回空页且仍有游标');
  }while(cursor);
  return [...rows.values()];
}
