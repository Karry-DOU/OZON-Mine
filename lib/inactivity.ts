import {moscowDay,shiftDay,DAY} from './replenishment.ts';

export const IDLE_HORIZON=90;
export const idleDefaults={warning:14,critical:30};
export type IdleRules=typeof idleDefaults;
export function validateIdleRules(input:IdleRules):IdleRules {
  if(!input||![input.warning,input.critical].every(n=>Number.isInteger(n)&&n>=1&&n<=90)||input.critical<=input.warning)throw new Error('预警天数须为 1–89，严重预警须更大且不超过 90 天');
  return {warning:input.warning,critical:input.critical};
}
export function idleWindow(offset:number,today=moscowDay()){
  return {start:new Date(shiftDay(today,-offset-30)+'T00:00:00+03:00').toISOString(),end:new Date(shiftDay(today,-offset)+'T00:00:00+03:00').toISOString()};
}
export type SalesWindow={at:string;window:{start:string;end:string};items:{offer:string;cluster:string;direction:string;date:string;quantity:number}[]};
type CoveredDay={at:string;sales:Map<string,number>;unmapped:Set<string>};
export function coveredDaily(row:{offer:string;cluster:string},coverage:Map<string,CoveredDay>,period:number,today=moscowDay()):number|null{
  let quantity=0;
  for(let i=1;i<=period;i++){
    const day=coverage.get(shiftDay(today,-i));
    if(!day||day.unmapped.has(row.offer))return null;
    quantity+=day.sales.get(JSON.stringify([row.offer,row.cluster]))||0;
  }
  return quantity/period;
}
export function salesCoverage(windows:(SalesWindow|null)[],clusterName:(s:string)=>string|undefined,now=new Date()){
  const today=moscowDay(now),days=new Map<string,CoveredDay>();
  for(const data of windows){
    if(!data?.window||!Array.isArray(data.items)||!Number.isFinite(Date.parse(data.at))||now.getTime()-Date.parse(data.at)>DAY)continue;
    const start=moscowDay(new Date(data.window.start)),end=moscowDay(new Date(data.window.end));
    const rows=new Map<string,CoveredDay>();
    for(let i=1;i<=IDLE_HORIZON;i++){
      const date=shiftDay(today,-i);if(date<start||date>=end)continue;
      // Only complete Moscow days fully covered by the fetched interval can prove a zero.
      if(Date.parse(data.window.start)>Date.parse(date+'T00:00:00+03:00')||Date.parse(data.window.end)<Date.parse(shiftDay(date,1)+'T00:00:00+03:00'))continue;
      rows.set(date,{at:data.at,sales:new Map(),unmapped:new Set()});
    }
    for(const r of data.items){
      const day=rows.get(r.date);if(!day||r.direction!=='from')continue;
      if(!Number.isFinite(r.quantity)||r.quantity<0){day.unmapped.add(r.offer);continue;}
      if(!r.quantity)continue;
      const cluster=clusterName(r.cluster);
      if(!cluster||cluster==='未映射集群'){day.unmapped.add(r.offer);continue;}
      const key=JSON.stringify([r.offer,cluster]);day.sales.set(key,(day.sales.get(key)||0)+r.quantity);
    }
    // Windows overlap: use the most recently fetched whole day, never sum the same orders twice.
    for(const [date,day] of rows)if(!days.has(date)||day.at>days.get(date)!.at)days.set(date,day);
  }
  return days;
}
export function inactivityFor(row:{offer:string;cluster:string;available:number|null},coverage:Map<string,CoveredDay>,rules:IdleRules,reliable:boolean,today=moscowDay()){
  let days=0,lastSale:string|null=null,salesAt:string|null=null,reason='',lowerBound=true;
  for(let i=1;i<=IDLE_HORIZON;i++){
    const date=shiftDay(today,-i),day=coverage.get(date);
    if(!day){reason='历史销量覆盖不足或超过 24 小时未更新';break;}
    const quantity=day.sales.get(JSON.stringify([row.offer,row.cluster]))||0;
    if(quantity>0){lastSale=date;lowerBound=false;break;}
    if(day.unmapped.has(row.offer)){reason='该货号存在无法归属到发货集群的订单';break;}
    if(!salesAt||day.at<salesAt)salesAt=day.at;
    days++;
  }
  const unknown=!reliable||row.available===null||row.cluster==='未映射集群'||!days&&!lastSale;
  const level=unknown?'unknown':row.available!<=0?'empty':days>=rules.critical?'critical':days>=rules.warning?'warning':days>0?'watch':'active';
  if(!reliable)reason='库存过期或同步失败，请先更新库存';
  else if(row.available===null)reason='可售库存数量未知';
  else if(row.cluster==='未映射集群')reason='库存集群未映射';
  return {days:!days&&!lastSale?null:days,lastSale,lowerBound,level,reason,salesAt,through:shiftDay(today,-1)};
}
