import {amountPreview} from './cloud-diagnostics.ts';

export type Charge = {settledUnits?:number; code?:string; originalName?:string; name:string; sku:string; amount:number; offer?:string};
export type Entry = {
  id:string; serial:string; day:string; currency:string; total:number; charges:Charge[];
  unresolved?:boolean; unresolvedReason?:string; relatedSkus?:string[];
};
export type Statement = {storeId:string; store:string; entries:Entry[]};
export type Policy = {multiple:number};
export const defaultPolicy:Policy={multiple:2};
export function cents(value:unknown){
  const invalid=(reason:string)=>new Error(reason+'，原值 '+amountPreview(value));
  if(typeof value!=='string'&&(typeof value!=='number'||!Number.isFinite(value)))
    throw invalid('金额缺失或格式异常');
  // Very small finite numbers can stringify in exponent notation.
  if(typeof value==='number'&&Math.abs(value)<1e-6)return 0;
  const raw=String(value).trim().replace(/^₽\s*|\s*₽$/g,'').replace('−','-').replace(',','.');
  const match=/^([+-]?)(\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:\.(\d+))?$/.exec(raw);
  if(!match)throw invalid('金额缺失或格式异常');
  // Round the unsigned decimal once, then apply the sign (ties away from zero).
  const fraction=match[3]??'';
  const minor=Number(match[2].replace(/\s/g,'')+fraction.slice(0,2).padEnd(2,'0'));
  const rounded=minor+(fraction[2]>='5'?1:0);
  if(!Number.isSafeInteger(rounded))throw invalid('金额超出可核对范围');
  return match[1]==='-'&&rounded!==0?-rounded:rounded;
}
export const money=(amount:number)=> (amount/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
export function billingDays(from:string,to:string){
  for(const s of [from,to])if(!/^\d{4}-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw new Error('请选择有效日期');
  const n=1+(Date.parse(to)-Date.parse(from))/86400000;
  if(n<1||n>31)throw new Error('请选择连续 1 至 31 天');
  return Array.from({length:n},(_,i)=>new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10));
}

function newGroup(storeId:string,store:string,e:Entry){
  return {storeId,store,id:e.id,serial:e.serial,currency:e.currency,net:0,income:0,expense:0,
    entries:[] as Entry[],fees:new Map<string,number>(),skus:new Set<string>(),reasons:[] as string[],
    spikes:new Map<string,number>(),unresolved:false};
}
export type Bill=ReturnType<typeof newGroup>;
// Work in signed minor units. Only operation totals affect the balance.
// Service components explain each operation, never a second set of postings.
export function bills(reports:Statement[],policy:Policy){
  const groups=new Map<string,Bill>();
  for(const report of reports)for(const e of report.entries){
    const key=JSON.stringify([report.storeId,e.currency,e.id||null,e.id?'':e.serial]);
    const g=groups.get(key)??newGroup(report.storeId,report.store,e);
    groups.set(key,g);
    g.entries.push(e);g.net+=e.total;
    if(e.unresolved)g.unresolved=true;
    for(const sku of e.relatedSkus??[])g.skus.add(sku);
    for(const c of e.charges){
      if(c.sku)g.skus.add(c.sku);
      if(c.amount>=0)g.income+=c.amount;
      else {
        g.expense-=c.amount;
        g.fees.set(c.name,(g.fees.get(c.name)??0)-c.amount);
      }
    }
  }
  const all=[...groups.values()];
  const peers=new Map<string,number[]>();
  const peerKey=(g:Bill,name:string)=>JSON.stringify([g.storeId,g.currency,[...g.skus][0],name]);
  const comparable=(g:Bill)=>!!g.id&&g.skus.size===1&&!g.unresolved&&policy.multiple>1;
  for(const g of all)if(comparable(g))for(const [name,value] of g.fees){
    if(name==='销售冲回')continue;
    const key=peerKey(g,name);
    if(!peers.has(key))peers.set(key,[]);
    peers.get(key)!.push(value);
  }
  for(const list of peers.values())list.sort((a,b)=>a-b);
  for(const g of all){
    if(!g.id)continue;
    if(g.net<0)g.reasons.push('净额为负');
    if(comparable(g))for(const [name,value] of g.fees){
      const list=peers.get(peerKey(g,name));
      if(!list||list.length<6)continue;
      // A high outlier must be above the midpoint, so removing it leaves
      // the lower n-1 samples' median unchanged.
      const i=Math.floor((list.length-2)/2);
      const base=(list[i]+list[Math.floor((list.length-1)/2)])/2;
      if(value>base*policy.multiple){
        g.spikes.set(name,base);
        g.reasons.push(name+'偏高');
      }
    }
  }
  return all.sort((a,b)=>Number(!!b.reasons.length)-Number(!!a.reasons.length)||a.net-b.net||b.expense-a.expense);
}
