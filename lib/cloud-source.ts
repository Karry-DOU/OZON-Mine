import {cents} from './order-finance';
import {ozon} from './ozon';
import type {Store} from './server';
import {readAccrualDay} from './finance-accrual';
import {fullReport,decodeReportPage,reportBody} from './returns';
import {returnType,returnStatus} from './returns-display';
import {adsCredential,readCampaignDays} from './ads-server';

export type Line=(string|number|null)[];
type Posting={posting_number:string;order_number?:string;status:string;products:{sku:number|string;name:string;quantity:number;price:string;currency_code?:string}[]};
type Page={postings:Posting[];has_next?:boolean;next_cursor?:string;cursor?:string};
const limit=100;
async function orders(store:Store,day:string,fbs:boolean){
 const filter={since:day+'T00:00:00.000Z',to:day+'T23:59:59.999Z'};
 const rows:Line[]=[],seen=new Set<string>(),visited=new Set<string>();
 let cursor='',offset=0;
 for(let i=0;i<100;i++){
  const page:Page=fbs?(await ozon<{result:Page}>(store,'/v3/posting/fbs/list',{filter,limit,offset,dir:'ASC'})).result:
   await ozon<Page>(store,'/v3/posting/fbo/list',{filter,limit,cursor,sort_dir:'asc',with:{financial_data:true}});
  if(!Array.isArray(page?.postings))throw Error('订单响应异常');
  for(const p of page.postings){
   if(!p.posting_number||!p.status||!Array.isArray(p.products)||!p.products.length)throw Error('订单不完整');
   if(seen.has(p.posting_number))throw Error('订单分页重复');
   seen.add(p.posting_number);
   if(p.status==='cancelled')continue;
   for(const item of p.products){
    const q=Number(item.quantity),price=cents(item.price);
    if(!item.sku||!Number.isSafeInteger(q)||q<=0||price<0||!Number.isSafeInteger(price*q)||
      (item.currency_code&&item.currency_code!=='RUB'))throw Error('订单金额、币种或件数无法确认');
    rows.push([day,store.name,String(item.sku),item.name||'',p.order_number||p.posting_number,p.posting_number,
      p.status==='delivered'?'已签收':p.status,q,price*q/100,rows.length+1]);
   }
  }
  const next=page.cursor||page.next_cursor||'';
  if(page.has_next===false||(page.has_next==null&&!next&&page.postings.length<limit))return rows;
  if(!page.postings.length||(!fbs&&(!next||visited.has(next))))throw Error('订单分页不完整');
  offset+=page.postings.length;cursor=next;visited.add(next);
 }
 throw Error('单日订单分页超限');
}
export async function collectDay(store:Store,day:string,kind:'seller'|'ads'){
 const shop=store.name;
 if(kind==='ads'){
  const auth=await adsCredential(store);
  if(!auth)throw Error('广告凭据未配置');
  const ads=await readCampaignDays(auth,day);
  if(ads.some(r=>r.date!==day||r.spend===null))throw Error('广告日报日期不匹配');
  return {kind,day,shop,ads};
 }
 const orderLines=[...await orders(store,day,false),...await orders(store,day,true)];
 const entries=await readAccrualDay(day,last_id=>ozon(store,'/v1/finance/accrual/by-day',{date:day,last_id}));
 const finance:Line[]=[];
 for(const e of entries){
  if(e.currency!=='RUB')throw Error('计费币种非 RUB');
  for(const c of e.charges)finance.push([day,shop,c.sku,'',e.id,c.name,c.amount/100,c.amount/100,'AO',e.serial]);
 }
 const rows=await fullReport('returns',async cursor=>decodeReportPage('returns',
    await ozon(store,'/v1/returns/list',reportBody('returns',day,day,cursor))));
 const returns=rows.map((r,i):Line=>{
  if(r.review||!r.time||!r.sku||!r.quantity||!r.number)throw Error('退货记录不完整或存在冲突');
  return [r.time,shop,r.sku,r.productName||'',returnType(r.returnType),r.posting,r.returnBarcode,r.quantity,
    returnStatus(r.statusLabel||r.statusCode),r.reason||r.rawReason,null,r.number,i+1];
 });
 return {kind,day,shop,orderLines,finance,returns};
}
export type CloudDay=Awaited<ReturnType<typeof collectDay>>;
