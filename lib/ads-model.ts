import {moscowDay,shiftDay} from './replenishment.ts';
import {reportRows} from './ads-recovery.ts';
export type AdMetrics={spend:number|null;views:number|null;clicks:number|null;carts?:number|null;orders:number|null;revenue:number|null};
export const adDefaults={maxAcos:30,minSpend:500,minClicks:30,stockDays:7,margin:null as number|null};
export type AdRules=typeof adDefaults;
export function adRules(input:Record<string,unknown>):AdRules{
 const n=(k:string,min:number,max:number)=>{const v=input?.[k];if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw new Error('广告评估阈值超出范围');return v;};
 const margin=input?.margin;if(margin!==null&&(typeof margin!=='number'||!Number.isFinite(margin)||margin<=0||margin>100))throw new Error('广告前贡献毛利率须大于 0 且不超过 100%，也可留空');
 return {maxAcos:n('maxAcos',1,1000),minSpend:n('minSpend',1,10000000),minClicks:n('minClicks',1,1000000),stockDays:n('stockDays',1,365),margin};
}
export function adWindow(days:number,today=moscowDay()){
 if(![7,14,28].includes(days))throw new Error('广告统计周期须为 7、14 或 28 天');
 return {days,today,from:shiftDay(today,-days),to:shiftDay(today,-1),previousFrom:shiftDay(today,-days*2)};
}
export function adNumber(v:unknown):number|null{
 if(v===null||v===undefined||v==='')return null;
 const text=String(v).trim().replace(/[\s\u00a0\u202f]/g,'').replace(',','.');
 if(!/^\d+(\.\d+)?$/.test(text))return null;
 const n=Number(text);return Number.isFinite(n)?n:null;
}
export function adDate(v:unknown){const s=String(v||'');const m=s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);const date=m?`${m[3]}-${m[2]}-${m[1]}`:s;if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw new Error('广告报表日期格式已变化');return date;}
function cartCount(row:Record<string,unknown>){
 return adNumber(row.toCart??row.addToCart??row.addToCartCount??row.carts??row.to_cart??row.add_to_cart);
}
export function addMetrics(rows:AdMetrics[]):AdMetrics{
 const value=(k:keyof AdMetrics)=>!rows.length?0:rows.some(r=>r[k]==null)?null:rows.reduce((s,r)=>s+r[k]!,0);
 return {spend:value('spend'),views:value('views'),clicks:value('clicks'),carts:rows.length?value('carts'):null,orders:value('orders'),revenue:value('revenue')};
}
export function ratios(m:AdMetrics){
 const divide=(a:number|null,b:number|null,factor=1)=>a===null||b===null||b<=0?null:a/b*factor;
 return {cartRate:divide(m.carts??null,m.clicks,100),ctr:divide(m.clicks,m.views,100),cpc:divide(m.spend,m.clicks),cvr:divide(m.orders,m.clicks,100),cpa:divide(m.spend,m.orders),acos:divide(m.spend,m.revenue,100),roas:divide(m.revenue,m.spend)};
}
export function evaluateAd(row:AdMetrics&{attribution?:boolean;stale?:boolean;payment?:string},rules:AdRules,stock?:{stale:boolean;available:number|null;coverage:number|null;stop?:{stopped:boolean}|null}){
 const r=ratios(row),flags:{code:string;label:string;color:string;advice:string}[]=[];
 if(row.stale)return [{code:'stale',label:'数据待更新',color:'gray',advice:'报表超过 24 小时或本次同步失败，先更新再评估。'}];
 if(row.spend===null)return [{code:'unknown',label:'数据不足',color:'gray',advice:'花费字段缺失，不能按零处理。'}];
 if(row.spend>0&&stock&&!stock.stale&&stock.available!==null){
  if(stock.stop?.stopped)flags.push({code:'stopped',label:'停售仍有花费',color:'red',advice:'周期内发生广告花费，请到 Ozon 核对当前投放状态。'});
  else if(stock.available===0)flags.push({code:'out',label:'缺货投放风险',color:'red',advice:'当前 FBO 库存为零，请核对可履约渠道与投放状态。'});
  else if(stock.coverage!==null&&stock.coverage<=rules.stockDays)flags.push({code:'low-stock',label:'库存偏紧',color:'amber',advice:'先核对补货到货时间，再决定是否扩大投放。'});
 }
 if(row.attribution===false){flags.push({code:'attribution',label:'归因待核对',color:'gray',advice:'该广告类型的日报订单口径不完整，请查看对应专用报表；不据此判断零成交。'});return flags;}
 if(row.orders===null||row.revenue===null){flags.push({code:'unknown',label:'数据不足',color:'gray',advice:'订单或归因销售额缺失，暂停效果判断。'});return flags;}
 if(row.spend===0){flags.push({code:'idle',label:'无花费',color:'gray',advice:'所选周期没有报告花费。'});return flags;}
 if(row.spend<rules.minSpend||(row.payment==='CPC'&&(row.clicks===null||row.clicks<rules.minClicks))){flags.push({code:'sample',label:'样本不足',color:'gray',advice:'未达到评估花费或点击门槛，继续观察，勿据短期波动判断。'});return flags;}
 if(row.orders===0)flags.push({code:'no-orders',label:'花费未见归因订单',color:'red',advice:'检查关键词、价格、商品页和归因延迟；建议人工复核。'});
 else if(r.acos!==null&&r.acos>rules.maxAcos)flags.push({code:'high-acos',label:'ACOS 超标',color:'amber',advice:'广告费占归因销售额偏高，可核对出价、转化率与商品毛利。'});
 else flags.push({code:'within',label:'目标范围内',color:'blue',advice:'当前 ACOS 在设定目标内；不代表盈利或广告带来的增量效果。'});
 if(rules.margin!==null&&r.acos!==null&&r.acos>rules.margin)flags.push({code:'margin',label:'超贡献毛利线',color:'red',advice:'广告费率高于填写的广告前贡献毛利率；未计退货与归因偏差，需核算实际利润。'});
 return flags;
}
export function parseDaily(raw:unknown){
 const rows=(raw as {rows?:Record<string,unknown>[]})?.rows;
 if(!Array.isArray(rows))throw new Error('广告日报结构已变化，未覆盖原缓存');
 const seen=new Set<string>();return rows.map((r)=>{
  if(!/^\d+$/.test(String(r.id)))throw new Error('广告日报缺少活动标识');
  const date=adDate(r.date),key=r.id+'|'+date;if(seen.has(key))throw new Error('广告日报存在重复活动日期');seen.add(key);
  return {campaignId:String(r.id),title:String(r.title||''),date,spend:adNumber(r.moneySpent),views:adNumber(r.views),clicks:adNumber(r.clicks),carts:cartCount(r),orders:adNumber(r.orders),revenue:adNumber(r.ordersMoney)};
 });
}
export function parseAllPromotion(raw:unknown){
 return reportRows(raw,'全商品推广报表').map((r)=>({date:adDate(r.date),spend:adNumber(r.expense),views:null,clicks:null,orders:addMetrics([{spend:0,views:0,clicks:0,orders:adNumber(r.orders_from_search),revenue:adNumber(r.sales_from_search)},{spend:0,views:0,clicks:0,orders:adNumber(r.orders_from_recommendation),revenue:adNumber(r.sales_from_recommendation)}]).orders,revenue:addMetrics([{spend:0,views:0,clicks:0,orders:0,revenue:adNumber(r.sales_from_search)},{spend:0,views:0,clicks:0,orders:0,revenue:adNumber(r.sales_from_recommendation)}]).revenue}));
}
export function parseSelectedPromotion(raw:unknown){
 return reportRows(raw,'选品推广报表').map((r)=>{if(!r.OfferID&&!r.SKU)throw new Error('选品推广缺少商品标识');return {offer:String(r.OfferID||''),sku:String(r.SKU||''),name:String(r.Title||''),payment:'CPO',source:'CPO 选品',spend:adNumber(r.MoneySpent),orders:adNumber(r.Orders),revenue:adNumber(r.OrdersMoney),views:null,clicks:null};});
}
export function parseCpc(raw:unknown,ids:string[]){
 const rows=[];for(const id of ids){const report=(raw as Record<string,{report?:{rows?:Record<string,unknown>[]}}>)?.[id]?.report;if(!Array.isArray(report?.rows))throw new Error('点击广告商品报表结构已变化');
  for(const r of report.rows){const sku=String(r.sku??r.SKU??'');if(!sku)throw new Error('点击广告报表缺少商品标识');rows.push({sku,offer:String(r.offerId??r.offer_id??''),name:String(r.title??r.name??''),campaignId:id,payment:'CPC',source:'CPC 商品',spend:adNumber(r.moneySpent),views:adNumber(r.views),clicks:adNumber(r.clicks),carts:cartCount(r),orders:adNumber(r.orders),revenue:adNumber(r.ordersMoney)});}
 }return rows;
}
export function normalizeAdClient(v:unknown){let s=String(v||'').trim();const m=s.match(/^\[[^\]]*\]\(mailto:([^)]*)\)$/);if(m)s=m[1];return s.replace(/^mailto:/i,'').trim();}
