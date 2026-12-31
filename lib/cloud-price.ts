import {amountPreview,safeField,syncReason} from './cloud-diagnostics.ts';

type PriceField={sku:string|number;price?:unknown;currency?:string;currency_code?:string};
export type OrderProduct=PriceField&{offer_id?:string;name:string;quantity:number};
export type Posting={
 posting_number:string;order_number?:string;status:string;products:OrderProduct[];
 financial_data?:{products?:PriceField[]};
};
export type PostingEndpoint='/v3/posting/fbo/list'|'/v4/posting/fbs/list';
export class OrderPriceError extends Error {}

const missing=(value:unknown)=>value==null||typeof value==='string'&&!value.trim();
function checkCurrency(field:object){
 for(const [key,value] of Object.entries(field)){
  if(!/^currency(?:_code)?$/i.test(key))continue;
  if(typeof value!=='string'||value.trim().toUpperCase()!=='RUB')throw Error('订单币种非 RUB');
 }
}
function unpack(price:unknown){
 if(price===null||typeof price!=='object')return price;
 if(Array.isArray(price)||!('amount' in price)||missing(price.amount))throw Error('订单价格 amount 缺失或格式异常');
 checkCurrency(price);
 return price.amount;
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
 let source='item.price',rawPrice=item.price;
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
  rawPrice=field.price;
  checkCurrency(item);
  if(field!==item)checkCurrency(field);
  const amount=unpack(rawPrice);
  const cents=lineCents(amount,quantity);
  return {unit:String(amount).trim(),cents};
 }catch(error){
  const reason=syncReason(error);
  const context={store:safeField(store),endpoint,posting_number:safeField(p.posting_number),status:safeField(p.status),
   sku:safeField(item.sku),offer_id:safeField(item.offer_id),rawPriceType:typeof rawPrice,rawPrice:amountPreview(rawPrice),source};
  console.error({event:'ozon_order_price_invalid',reason,...context});
  throw new OrderPriceError(reason+' '+JSON.stringify(context));
 }
}
