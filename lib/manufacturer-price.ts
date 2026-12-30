import type {PriceRow} from './pricing.ts';
export type ManufacturerPrice={offer:string;amount:number;currency:'RUB'};
export type ManufacturerPriceChange={offer:string;amount:number|null;currency:'RUB'};
export function validateManufacturerPrices(raw:unknown,rows:PriceRow[]):ManufacturerPriceChange[]{
  if(!Array.isArray(raw)||!raw.length||raw.length>1000)throw new Error('每次请选择 1–1000 个货号');
  const available=new Map(rows.map(r=>[r.offer,r])),seen=new Set<string>();
  return raw.map(record=>{
    if(!record||typeof record.offer!=='string'||!record.offer.trim()||seen.has(record.offer))throw new Error('货号缺失或重复');
    seen.add(record.offer);
    const row=available.get(record.offer);
    if(!row)throw new Error(record.offer+'：当前店铺没有此货号，请刷新后核对');
    if(row.siteCurrency!=='RUB'&&row.promoCurrency!=='RUB')throw new Error(record.offer+'：厂家控价仅支持卢布商品');
    const amount=record.amount;
    if(amount!==null&&(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||amount>1e10||Number(amount.toFixed(2))!==amount))throw new Error(record.offer+'：厂家控价须为正数，最多两位小数；清除请留空');
    return {offer:record.offer,amount,currency:'RUB'};
  });
}
