export const drivers = [
  ['purchase','采购成本','CNY'],['packing','打包成本','CNY'],['inbound','头程到仓','CNY'],['fx','汇率','RUB/CNY'],
  ['returns','退货率','%'],['scrap','退货报废比例','%'],['ads','广告比例','%'],
  ['adsBase','广告基数（1 发货 / 2 留存）','选项'],['adsBalance','广告余额扣除比例','%'],
  ['commissionRefund','退佣比例','%'],['acquiring','收单费率','%'],['acquiringRefund','退收单比例','%'],
  ['low','佣金率 ≤100 RUB','%'],['mid','佣金率 >100 至 300 RUB','%'],['high','佣金率 >300 至 50 万 RUB','%'],['top','佣金率 >50 万 RUB','%'],
  ['routeLow','路线费 ≤300 RUB','RUB'],['routeHigh','路线费 >300 RUB','RUB'],['handover','交接与揽收','RUB'],['last','额外末端配送','RUB'],
  ['reverse','逆向物流 / 退货件','RUB'],['returnExtra','退货额外平台费 / 退货件','RUB'],
  ['remit','回款服务费率','%'],['tax','税费准备金率','%'],
] as const;
export type Driver=typeof drivers[number][0];
export type Inputs=Partial<Record<Driver,number>>;
export type SheetModel={offer:string;inputs:Inputs};
export const sheetDefaults:Inputs={fx:13,inbound:5,returns:2,scrap:0,ads:10,adsBase:1,adsBalance:100,commissionRefund:100,acquiring:1,acquiringRefund:100,handover:0,last:25,reverse:0,returnExtra:0,remit:3,tax:10};
export const moneyLines=[
 ['retained','退货后收入','RUB','AC'],['ad','广告费','RUB','AD'],['commission','佣金','RUB','AE'],['card','收单费','RUB','AF'],['forward','正向物流与交接','RUB','AG'],['back','退货物流平台费','RUB','AH'],['platform','平台净扣款','RUB','AI'],['payout','回款','RUB','AJ'],['service','回款服务费（单列）','RUB','AK'],['received','具体回款','CNY','AL'],['stock','到仓成本消耗','CNY','AM'],['reserve','税费准备金','CNY','AN'],['cost','成本合计','CNY','AO'],['profit','毛利','CNY','AP'],['onCost','毛利 / 成本','%','AQ'],['margin','毛利率','%','AR'],
] as const;
export const tier=(p:number)=>p<=100?'low':p<=300?'mid':p<=500000?'high':'top';
export function sheetEstimate(price:number|null,v:Inputs){
  const p=price!==null&&price>0?price:NaN;
  const n=(k:Driver)=>v[k]??NaN,rate=(k:Driver)=>n(k)/100;
  const r=rate('returns'),keep=1-r,fx=n('fx');
  const retained=p*keep,ad=p*rate('ads')*(v.adsBase===1?1:v.adsBase===2?keep:NaN);
  const commission=p*rate(tier(p))*(1-r*rate('commissionRefund'));
  const card=p*rate('acquiring')*(1-r*rate('acquiringRefund'));
  const forward=(Number.isFinite(p)?n(p<=300?'routeLow':'routeHigh'):NaN)+n('handover')+n('last');
  const back=r*(n('reverse')+n('returnExtra'));
  const platform=commission+card+forward+back+ad*rate('adsBalance');
  const payout=retained-platform,service=payout*rate('remit'),received=payout/fx;
  const stock=(n('purchase')+n('inbound')+(v.packing??0))*(keep+r*rate('scrap'));
  const reserve=received*keep*rate('tax'),cost=stock+reserve,profit=received-cost;
  return {retained,ad,commission,card,forward,back,platform,payout,service,received,stock,reserve,cost,profit,onCost:profit/cost*100,margin:profit/(retained/fx)*100};
}
export function checkModels(raw:unknown,catalog:{offer:string;promoCurrency:string}[]):SheetModel[]{
  if(!Array.isArray(raw)||!raw.length||raw.length>1000)throw new Error('每次请保存 1 至 1000 个货号');
  const units=new Map(catalog.map(r=>[r.offer,r.promoCurrency])),seen=new Set<string>();
  return raw.map(row=>{
    if(!row||units.get(row.offer)!=='RUB'||seen.has(row.offer))throw new Error('货号缺失、重复或非 RUB：'+String(row?.offer));
    seen.add(row.offer);
    if(!row.inputs||typeof row.inputs!=='object'||Array.isArray(row.inputs))throw new Error('测算参数无效');
    const inputs:Inputs={};
    for(const [key,value] of Object.entries(row.inputs)){
      const field=drivers.find(d=>d[0]===key);
      if(!field||typeof value!=='number'||!Number.isFinite(value)||value<0||value>1e10||
        (field[2]==='%'&&value>100)||(key==='fx'&&value<=0)||(key==='adsBase'&&value!==1&&value!==2))throw new Error(row.offer+' 的'+(field?.[1]??key)+'无效');
      inputs[field[0]]=value;
    }
    return {offer:row.offer,inputs};
  });
}
export type Observation={at:string;site:number;promo:number;currency:string};
export function groupedSheetFees(price:number|null,inputs:Inputs){
  const r=sheetEstimate(price,inputs);
  return [
    ['退货后收入','RUB',r.retained],
    ['佣金与收单费','RUB',r.commission+r.card],
    ['正向配送与退货费用','RUB',r.forward+r.back],
    ['广告扣款','RUB',r.ad*(inputs.adsBalance??NaN)/100],
    ['平台净扣款','RUB',r.platform],
    ['折算回款','CNY',r.received],
    ['到仓成本消耗','CNY',r.stock],
    ['税费准备金','CNY',r.reserve],
    ['毛利','CNY',r.profit],
    ['毛利率','%',r.margin],
  ] as const;
}
export const discountRatio=(s:number,p:number)=>s/p*100;
export function discountSeries(points:Observation[]){
  return points.map((p,i)=>{
    const rate=discountRatio(p.site,p.promo),prev=points[i+1];
    return {...p,rate,delta:prev&&prev.currency===p.currency?rate-discountRatio(prev.site,prev.promo):null};
  });
}
