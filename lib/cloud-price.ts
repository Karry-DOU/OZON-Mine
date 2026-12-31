type PriceField={sku:string|number;price?:unknown;currency_code?:string};
export type OrderProduct=PriceField&{offer_id?:string;name:string;quantity:number};
export type Posting={
 posting_number:string;order_number?:string;status:string;products:OrderProduct[];
 financial_data?:{products?:PriceField[]};
};
export type PostingEndpoint='/v3/posting/fbo/list'|'/v3/posting/fbs/list';
export class OrderPriceError extends Error {}

const missing=(value:unknown)=>value==null||typeof value==='string'&&!value.trim();
const sensitive=/api[\s_-]*key|client[\s_-]*id|cookie|authorization|bearer|token|secret|password/i;
function safeField(value:unknown){
 if(typeof value!=='string'&&typeof value!=='number')return '';
 return sensitive.test(String(value))?'[redacted]':value;
}
function preview(value:unknown){
 // Only the price field is inspected. Never serialize headers or the whole posting.
 try{
  const raw=JSON.stringify(value)??'undefined';
  return sensitive.test(raw)?'[redacted]':raw.slice(0,80);
 }catch{return '[unserializable]'}
}

// Multiply the original decimal before rounding the line once, half up to kopecks.
export function lineCents(value:unknown,quantity:number){
 const raw=typeof value==='string'?value.trim():
  typeof value==='number'&&Number.isFinite(value)&&value>=0?String(value):'';
 if(!/^(?:\d+|\d*\.\d+)$/.test(raw))throw Error('价格格式异常');
 const [whole,fraction='']=raw.split('.');
 const digits=(whole+fraction).replace(/^0+/,'');
 if(!digits)return 0;
 if(digits.length>fraction.length+14||fraction.length>1024)throw Error('价格超出可核对范围');
 const scale=BigInt('1'+'0'.repeat(fraction.length));
 const product=BigInt(digits)*BigInt(quantity)*BigInt(100);
 const cents=Number((product+scale/BigInt(2))/scale);
 if(!Number.isSafeInteger(cents)||!cents)throw Error('非零行金额超出可核对范围');
 return cents;
}

export function orderLineCents(...args:Parameters<typeof orderPrice>){return orderPrice(...args).cents;}
export function orderPrice(store:string,endpoint:PostingEndpoint,p:Posting,item:OrderProduct,quantity:number){
 let source='item.price';
 try{
  let field:PriceField=item;
  if(missing(item.price)){
   source='financial_data.products.price';
   const products=p.financial_data?.products;
   const matches=Array.isArray(products)?products.filter(v=>(typeof v?.sku==='string'||Number.isSafeInteger(v?.sku))&&String(v.sku)===String(item.sku)):[];
   if(matches.length>1)throw Error('同 SKU 财务商品不唯一');
   if(!matches.length||missing(matches[0].price))throw Error('订单与财务商品均缺少价格，请核查取消单或赠品');
   field=matches[0];
  }
  if([item,field].some(v=>v.currency_code&&v.currency_code!=='RUB'))throw Error('订单币种非 RUB');
  return {unit:String(field.price).trim(),cents:lineCents(field.price,quantity)};
 }catch(error){
  const reason=error instanceof Error?error.message:'订单价格无法核对';
  const context={store:safeField(store),endpoint,posting_number:safeField(p.posting_number),status:safeField(p.status),
   sku:safeField(item.sku),offer_id:safeField(item.offer_id),rawPriceType:typeof item.price,rawPrice:preview(item.price),source};
  console.error({event:'ozon_order_price_invalid',reason,...context});
  throw new OrderPriceError(reason+' '+JSON.stringify(context));
 }
}
