export const defaultZone='Europe/Moscow';
const formats=new Map<string,Intl.DateTimeFormat>();
export function localDay(date:Date,zone=defaultZone){
  let formatter=formats.get(zone);
  if(!formatter){formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});formats.set(zone,formatter);}
  return formatter.format(date);
}
function shift(day:string,days:number){return new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);}
function midnight(day:string,zone:string){
  const utc=Date.parse(day+'T00:00:00Z');let lo=utc-86400000,hi=utc+86400000;
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(localDay(new Date(mid),zone)<day)lo=mid+1;else hi=mid;}
  return new Date(lo).toISOString();
}
export function reportingPeriod(now:Date,zone=defaultZone){
  const today=localDay(now,zone),day=shift(today,-1),first=shift(day,-7);
  return {day,first,zone,start:midnight(first,zone),end:midnight(today,zone)};
}
type SalesLine={offer:string;sku?:string;date:string;direction:string;quantity:number};
type StockLine={offer:string;available:number|null};
export function rankAdvice(lines:SalesLine[],stock:StockLine[],catalog:{offer:string;sku:string}[],period:ReturnType<typeof reportingPeriod>){
  const offers=new Map<string,Set<string>>();
  for(const p of catalog){const skus=offers.get(p.offer)??new Set<string>();if(p.sku)skus.add(p.sku);offers.set(p.offer,skus);}
  const avail=new Map<string,number|null>();
  for(const r of stock){const prev=avail.get(r.offer);avail.set(r.offer,r.available==null||prev===null?null:(prev??0)+r.available);}
  const counts=new Map<string,{offer:string;sku:string;y:number;week:number}>();
  for(const r of lines){
    if(r.direction!=='to'||r.date<period.first||r.date>period.day)continue;
    const known=offers.get(r.offer),sku=r.sku||(known?.size===1?[...known][0]:'');
    const key=JSON.stringify([r.offer,sku]),v=counts.get(key)??{offer:r.offer,sku,y:0,week:0};
    if(r.date===period.day)v.y+=r.quantity;else v.week+=r.quantity;counts.set(key,v);
  }
  return [...counts.values()].map(v=>{
    const avg=v.week/7,diff=v.y-avg,units=avail.get(v.offer),gap=Math.abs(diff);
    let priority=0,action='维持当前安排，继续核对后续订单。',watch='次日 FBO 销量';
    if(v.y>0&&units===0){priority=3;action='核对在途供货单和预计入库时间，再决定是否补货。';watch='可售库存及实际入库件数';}
    else if(diff<0){priority=2;action='核对商品曝光、访问与成交转化，排查销量回落的环节。';watch='次日销量、商品访问量与转化率';}
    else if(diff>0){priority=1;action='结合可售库存和到货时间复核备货量。';watch='次日销量及可售库存';}
    return {...v,avg,units:units??null,priority,gap,action,watch};
  }).sort((a,b)=>b.priority-a.priority||b.gap-a.gap||b.y-a.y||a.offer.localeCompare(b.offer)).slice(0,8);
}
export function priceDirection(current:unknown,target:unknown){
  function cents(x:unknown){if(typeof x!=='number'&&typeof x!=='string'||String(x).trim()==='')return null;const n=Number(x);return Number.isFinite(n)&&n>=0?Math.round(n*100):null;}
  const c=cents(current),t=cents(target);
  if(c===null||t===null)return {kind:'unknown',label:'暂无法判断'};
  return t>c?{kind:'up',label:'↑ 建议涨价'}:t<c?{kind:'down',label:'↓ 建议降价'}:{kind:'flat',label:'持平'};
}
