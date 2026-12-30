import {projection,type PriceRow} from './pricing.ts';
import {integerSalePrice,roundSalePrice,SALE_PRICE_ROUNDING} from './price-rounding.ts';

export const PRICE_BATCH_LIMIT=1000;
export const PRICE_SELECTION_LIMIT=1000;
export const PRICE_CONFIRMATION_TIMEOUT=30*60*1000;
export type PricePick={websiteAt?:string|null;storeId:string;offer:string;site:number|null;promo:number|null;siteCurrency:string;promoCurrency:string;target:number|null;required:number|null};
export type PriceState='ready'|'sending'|'success'|'failed'|'skipped'|'pending'|'expired';
export type PriceUpdateItem={
  key:string;storeId:string;storeName:string;offer:string;sku:string;productId:string;clientId:string;
  range?:{min:number;max:number};current:number|null;currentSale?:number|null;target:number|null;currency:string;delta:number|null;
  state:PriceState;reason:string;accepted:boolean;pick:PricePick;savedTarget:string;credentialTag:string;
  refreshedAt?:string;checkedBase?:number|null;checkedInteger?:number|null;checkError?:string;confirmationExpiredAt?:string;
  submittedTarget?:number;confirmationTarget?:number;submissionIssue?:string;retryAt?:string;
};
export type PricePlan={id:string;owner:string;createdAt:number;expiresAt:number;timedPreview?:boolean;dailyPreview?:boolean;daily?:boolean;dailyParent?:string;scheduledAt?:number;scheduleError?:string;status:'preview'|'scheduled'|'running'|'done'|'stale'|'cancelled';items:PriceUpdateItem[];startedAt?:number;finishedAt?:number;roundingRule?:typeof SALE_PRICE_ROUNDING};
const throttled=(message:string)=>/\b429\b|too[ _-]?many[ _-]?requests|rate[ _-]?limit|throttl/i.test(message);
export const legacyThrottled=(item:PriceUpdateItem)=>item.state==='failed'&&throttled(item.reason);
export const pickKey=(storeId:string,offer:string)=>JSON.stringify([storeId,offer]);
export const cents=(n:number)=>Math.round(n*100);
export const validPrice=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1e10&&Number(n.toFixed(2))===n;
export const priceText=(n:number)=>{if(!integerSalePrice(n))throw new Error('提交价必须是已确认的正整数');return String(n);};
export function sameCalculation(pick:PricePick,row:PriceRow|undefined){
  return !!row&&pick.site===row.site&&pick.promo===row.promo&&pick.siteCurrency===row.siteCurrency&&pick.promoCurrency===row.promoCurrency
    &&pick.required===projection(row,pick.target).required;
}
export function skipReason(pick:PricePick,allowEqual=false){
  if(!pick.offer.trim())return '缺少卖家货号';
  if(!validPrice(pick.target))return '未设置有效目标网站价（须为正数，最多两位小数）';
  if(!integerSalePrice(pick.required))return '所需促销价缺失或不是有效整数，请刷新后重新预览';
  if(!validPrice(pick.promo)||!validPrice(pick.site)||roundSalePrice(pick.promo)===null)return '当前价格缺失或无效，暂无法判断';
  if(!['RUB','CNY','USD','EUR','KZT','BYN'].includes(pick.promoCurrency)||pick.siteCurrency!==pick.promoCurrency)return '价格币种缺失、不支持或不一致';
  if(!allowEqual&&pick.required===roundSalePrice(pick.promo))return '取整后价格持平，无需改价';
  return '';
}
export function pricePayload(items:PriceUpdateItem[]){
  if(!items.length||items.length>PRICE_BATCH_LIMIT)throw new Error('改价批次大小无效');
  if(new Set(items.map(r=>r.clientId)).size!==1)throw new Error('禁止混用店铺凭据');
  if(new Set(items.map(r=>r.offer)).size!==items.length)throw new Error('批次货号重复');
  return {prices:items.map(r=>{
    if(!r.offer||!r.productId||!r.sku||!integerSalePrice(r.target)||!r.currency)throw new Error('商品标识或整数价格无效');
    // Intentionally omit old_price, min_price, premium_price and every promotion setting.
    return {offer_id:r.offer,price:priceText(r.target),currency_code:r.currency};
  })};
}
export function batches(items:PriceUpdateItem[]){
  const shops=new Map<string,PriceUpdateItem[]>();
  for(const r of items){if(r.state!=='ready')continue;const list=shops.get(r.storeId)||[];list.push(r);shops.set(r.storeId,list);}
  return [...shops.values()].flatMap(list=>Array.from({length:Math.ceil(list.length/PRICE_BATCH_LIMIT)},(_,i)=>list.slice(i*PRICE_BATCH_LIMIT,(i+1)*PRICE_BATCH_LIMIT)));
}
export function parsePriceResults(items:PriceUpdateItem[],data:unknown):PriceUpdateItem[]{
  const result=(data as {result?:{offer_id?:string;product_id?:string|number;updated?:boolean;errors?:{code?:unknown;message?:unknown}[]}[]})?.result;
  return items.map(item=>{
    const matched=Array.isArray(result)?result.filter((r)=>r?.offer_id===item.offer||(!r?.offer_id&&String(r?.product_id)===item.productId)):[];
    if(matched.length!==1)return {...item,state:'pending',reason:'未获得唯一的逐商品结果，待核对平台售价；不会自动重发',accepted:false};
    const r=matched[0];
    if(r.product_id!=null&&String(r.product_id)!==item.productId)return {...item,state:'pending',reason:'返回商品标识不一致，待核对；不会自动重发',accepted:false};
    if(!Array.isArray(r.errors))return {...item,state:'pending',reason:'接口结果缺少 errors 明细，待核对',accepted:false};
    if(r.updated===true&&r.errors.length===0)return {...item,state:'pending',reason:'Ozon 已接收，等待平台售价同步',accepted:true};
    const reason=r.errors.map((e)=>[e?.code,e?.message].filter(v=>typeof v==='string').join(' · ')).filter(Boolean).join('；').slice(0,1600);
    if(r.errors.some((e)=>throttled(String(e?.code??'')+' '+String(e?.message??'')))){
      return {...item,state:'pending',accepted:false,submissionIssue:'已限流，稍后重试',reason:'已限流，稍后重试。等待核实平台销售价'};
    }
    if(r.updated===true)return {...item,state:'pending',reason:'接口同时返回更新与错误：'+(reason||'待核对'),accepted:false};
    if(r.updated===false||r.errors.length)return {...item,state:'failed',reason:reason||'Ozon 返回 updated=false，未更新价格',accepted:false};
    return {...item,state:'pending',reason:'接口未确认更新结果，待核对；不会自动重发',accepted:false};
  });
}
export function priceCounts(items:PriceUpdateItem[]){
  return {success:items.filter(r=>r.state==='success'||r.accepted).length,failed:items.filter(r=>r.state==='failed').length,
    skipped:items.filter(r=>r.state==='skipped').length,pending:items.filter(r=>r.state==='pending'||r.state==='sending').length,
    ready:items.filter(r=>r.state==='ready').length,expired:items.filter(r=>r.state==='expired').length};
}

export function selectionsMatchPreview(picks:PricePick[],plan:PricePlan){
  if(plan.roundingRule!==SALE_PRICE_ROUNDING)return false;
  if(picks.length!==plan.items.length)return false;
  const byKey=new Map(picks.map(p=>[pickKey(p.storeId,p.offer),p]));
  return plan.items.every(r=>{
    const p=byKey.get(r.key),old=r.pick;
    return !!p&&p.site===old.site&&p.promo===old.promo&&p.siteCurrency===old.siteCurrency&&p.promoCurrency===old.promoCurrency&&p.target===old.target&&p.required===old.required;
  });
}
