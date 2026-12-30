import {projection,type PriceRow} from './pricing.ts';
import {integerSalePrice,roundSalePrice} from './price-rounding.ts';
import {skipReason,validPrice,type PricePlan,type PriceUpdateItem} from './price-update.ts';
import {PRICE_CLOCK_GRACE,PRICE_HOUR} from './price-clock.ts';

export const dayMs=24*PRICE_HOUR;
export type PriceRange={min:number;max:number};
export function validRange(range?:PriceRange):range is PriceRange{
 return !!range&&integerSalePrice(range.min)&&integerSalePrice(range.max)&&range.min<=range.max;
}
export function inRange(target:unknown,range?:PriceRange){
 return validRange(range)&&integerSalePrice(target)&&target>=range.min&&target<=range.max;
}
export function fixedTarget(item:PriceUpdateItem){
 try{
  const setting=JSON.parse(item.savedTarget);
  return setting?.offer===item.offer&&validPrice(setting.amount)&&setting.amount===item.pick.target&&setting.currency===item.currency;
 }catch{return false;}
}
export function approvedRanges(items:PriceUpdateItem[],input:unknown){
 const ready=items.filter(i=>i.state==='ready');
 if(!Array.isArray(input)||input.length!==ready.length)throw Error('请逐项设置允许的最低和最高售价');
 const byKey=new Map(input.map(v=>[v?.key,v]));
 return items.map(item=>{
  if(item.state!=='ready')return item;
  const value=byKey.get(item.key);
  if(!validRange(value))throw Error(item.offer+' 的上下限须为正整数，最低价不能高于最高价');
  if(!fixedTarget(item))throw Error(item.offer+' 请先保存固定目标网站价，再重新预览');
  return {...item,range:{min:value.min,max:value.max}};
 });
}
export function dailyDue(first:number,now:number){
 return first+Math.max(0,Math.floor((now-first)/dayMs))*dayMs;
}
export type DailySource={rows:Map<string,PriceRow>;blocked:Map<string,string>;error?:string};
export function dailyChild(parent:PricePlan,due:number,now:number,sources:Map<string,DailySource>):PricePlan{
 if(!parent.daily||parent.status!=='scheduled'||!parent.scheduledAt||due!==dailyDue(parent.scheduledAt,now)||now<due)throw Error('每日计划尚未到期或已取消');
 const missed=now>=due+PRICE_CLOCK_GRACE;
 const items=parent.items.filter(r=>r.state==='ready').map((item):PriceUpdateItem=>{
  const src=sources.get(item.storeId),row=src?.rows.get(item.offer);
  const pick={...item.pick,site:row?.site??null,promo:row?.promo??null,required:row?projection(row,item.pick.target).required:null};
  const target=pick.required,cur=roundSalePrice(pick.promo);
  const r={...item,pick,current:pick.promo,currentSale:row?.base??null,target,delta:target!==null&&cur!==null?target-cur:null,accepted:false,reason:''};
  let reason=missed?'错过当日执行窗口':src?.blocked.get(item.offer)||src?.error||'';
  if(!reason){
   if(!row||!row.base||!row.promo||!row.site||row.siteCurrency!==item.currency||row.promoCurrency!==item.currency)reason='最新价格缺失或币种变化';
   else if(!fixedTarget(item))reason='固定目标网站价无效';
   else if(!inRange(target,item.range))reason='计算售价超出允许范围或无效，不提交';
   else if(target===roundSalePrice(row.base))reason='平台销售价已一致';
   else reason=skipReason(pick);
  }
  return reason?{...r,state:'skipped',reason}:r;
 });
 const ready=items.some(i=>i.state==='ready');
 return {id:parent.id+'-'+due,owner:parent.owner,createdAt:now,expiresAt:due+PRICE_CLOCK_GRACE,
  scheduledAt:due,dailyParent:parent.id,status:ready?'scheduled':'done',...(ready?{}:{finishedAt:now}),items,roundingRule:parent.roundingRule};
}
