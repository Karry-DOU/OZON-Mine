import {parseCsv} from './operations.ts';
import type {Amounts} from './profit';
import {roundSalePrice,targetSalePrice} from './price-rounding.ts';

export type PriceRow = {offer:string; site:number|null; promo:number|null; base?:number|null; siteCurrency:string; promoCurrency:string; apiFees?:Amounts;priceCheckedAt?:string};

export function positivePrice(raw:unknown) {
  const s=String(raw??'').trim().replace(/^'/,'').replace(/[\s\u00a0\u202f]/g,'').replace(',','.');
  if(!/^\d+(\.\d+)?$/.test(s)) return null;
  const n=Number(s);
  return Number.isFinite(n)&&n>0?n:null;
}
export function projection(row:PriceRow,target:number|null) {
  if(!row.site || !row.promo || !row.siteCurrency || row.siteCurrency!==row.promoCurrency)
    return {discount:null,required:null,deviation:null,flag:false};
  const ratio=row.site/row.promo;
  const required=targetSalePrice(target,row.promo,row.site);
  const current=roundSalePrice(row.promo);
  const deviation=required===null||current===null?null:(required-current)/current*100;
  const flag=required!==null&&current!==null&&Math.abs(required-current)*100>3*current;
  return {discount:(1-ratio)*100,required,deviation,flag};
}
export const defaultAlertPercent = 5;

export function validAlertPercent(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  return value >= 0.01 && value <= 100 && Number(value.toFixed(2)) === value;
}

type SavedPriceTarget = {offer: string; amount: number; currency: string};

export function priceAlertSummary(rows: PriceRow[], targets: SavedPriceTarget[], percent: number) {
  const byOffer = new Map(targets.map(target => [target.offer, target]));
  const alerts: {offer: string; current: number; required: number; currency: string; deviation: number}[] = [];
  let comparable = 0;
  for (const row of rows) {
    const target = byOffer.get(row.offer);
    if (!target || target.currency !== row.siteCurrency || !row.promo || row.promo <= 0) continue;
    const {required, deviation} = projection(row, target.amount);
    if (required === null || deviation === null || !Number.isFinite(deviation)) continue;
    comparable++;
    const current=roundSalePrice(row.promo);if(current===null)continue;
    const currentCents = current * 100;
    const changeCents = Math.abs(required * 100 - currentCents);
    if (currentCents > 0 && changeCents * 10000 >= currentCents * Math.round(percent * 100)) {
      alerts.push({offer: row.offer, current, required, currency: row.promoCurrency, deviation});
    }
  }
  alerts.sort((a, b) => Math.abs(b.deviation) - Math.abs(a.deviation) || a.offer.localeCompare(b.offer));
  return {alerts, comparable};
}

export function websiteRows(text:string) {
  const [header,...body]=parseCsv(text,';');
  const offerIndex=header?.indexOf('Артикул')??-1;
  const priceIndex=header?.findIndex(h=>/^Цена на сайте(?:\s*[,（(]|$)/i.test(h.trim()))??-1;
  if(offerIndex<0||priceIndex<0) throw new Error('商品报告缺少货号或网站价格列');
  const unit=header[priceIndex].replace(/^Цена на сайте/i,'').replace(/[,()（）\s]/g,'').toUpperCase();
  const currency=({ '₽':'RUB','¥':'CNY','元':'CNY','$':'USD','€':'EUR','РУБ.':'RUB' } as Record<string,string>)[unit] || (/^[A-Z]{3}$/.test(unit)?unit:'');
  const rows=new Map<string,{site:number|null;siteCurrency:string}>();
  for(const cells of body) {
    if(cells.every(c=>!c.trim())) continue;
    const offer=cells[offerIndex]?.trim();
    if(!offer||cells.length!==header.length) throw new Error('商品报告存在缺失货号或不完整记录');
    const site=positivePrice(cells[priceIndex]);
    if(rows.has(offer)&&rows.get(offer)?.site!==site) throw new Error('同一货号的网站价格冲突');
    rows.set(offer,{site,siteCurrency:currency});
  }
  return rows;
}
