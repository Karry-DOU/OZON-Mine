import {orderPrice,type Posting,type PostingEndpoint} from './cloud-price';
import {ozon} from './ozon';
import {type Store,readState,writeState} from './server';
import {accrualNames} from './fee-rules';
import {readAccrualDay} from './finance-accrual';
import {fullReport,decodeReportPage,reportBody} from './returns';
import {returnType,returnStatus} from './returns-display';
import {adsCredential,readCampaignDays} from './ads-server';

export type Line=(string|number|null)[];
type Page={postings:Posting[];has_next?:boolean;next_cursor?:string;cursor?:string};
const limit=100;
async function orders(store:Store,day:string,fbs:boolean){
 const endpoint:PostingEndpoint=fbs?'/v3/posting/fbs/list':'/v3/posting/fbo/list';
 const filter={since:day+'T00:00:00.000Z',to:day+'T23:59:59.999Z'};
 const prices:string[]=[],rows:Line[]=[],seen=new Set<string>(),visited=new Set<string>();
 let cursor='',offset=0;
 for(let i=0;i<100;i++){
  const page:Page=fbs?(await ozon<{result:Page}>(store,endpoint,{filter,limit,offset,dir:'ASC'})).result:
   await ozon<Page>(store,endpoint,{filter,limit,cursor,sort_dir:'asc',with:{financial_data:true}});
  if(!Array.isArray(page?.postings))throw Error('订单响应异常');
  for(const p of page.postings){
   if(!p.posting_number||!p.status||!Array.isArray(p.products)||!p.products.length)throw Error('订单不完整');
   if(seen.has(p.posting_number))throw Error('订单分页重复');
   seen.add(p.posting_number);
   if(p.status==='cancelled')continue;
   for(const item of p.products){
    const q=Number(item.quantity);
    if(!item.sku||!Number.isSafeInteger(q)||q<=0)throw Error('订单 SKU 或件数无法确认');
    const {unit,cents:total}=orderPrice(store.name,endpoint,p,item,q);
    prices.push(unit);
    rows.push([day,store.name,String(item.sku),item.name||'',p.order_number||p.posting_number,p.posting_number,
      p.status==='delivered'?'已签收':p.status,q,total/100,rows.length+1]);
   }
  }
  const next=page.cursor||page.next_cursor||'';
  if(page.has_next===false||(page.has_next==null&&!next&&page.postings.length<limit))return {rows,prices};
  if(!page.postings.length||(!fbs&&(!next||visited.has(next))))throw Error('订单分页不完整');
  offset+=page.postings.length;cursor=next;visited.add(next);
 }
 throw Error('单日订单分页超限');
}
// Reuse the same dictionary for one shop throughout a multi-day sync.
// Published days keep their own snapshot and never consult a later dictionary.
async function feeDictionary(store:Store,ticket:string){
 const key='cloud-fee-types:'+store.id;
 const saved=await readState<{ticket:string;names:Record<string,string>}>(key);
 if(saved?.ticket===ticket)return saved.names;
 let names:Record<string,string>;
 try{
  names=accrualNames(await ozon<unknown>(store,'/v1/finance/accrual/types',{}));
 }catch{
  // The ledger remains usable by code. Unidentified types go to manual review.
  names={};
 }
 await writeState(key,{ticket,names});
 return names;
}
export async function collectDay(store:Store,day:string,kind:'seller'|'ads',ticket:string){
 const shop=store.name;
 if(kind==='ads'){
  const auth=await adsCredential(store);
  if(!auth)throw Error('广告凭据未配置');
  const ads=await readCampaignDays(auth,day);
  if(ads.some(r=>r.date!==day||r.spend===null))throw Error('广告日报日期不匹配');
  return {kind,day,shop,ads,storeId:store.id};
 }
 const fbo=await orders(store,day,false),fbs=await orders(store,day,true);
 const orderLines=[...fbo.rows,...fbs.rows],prices=[...fbo.prices,...fbs.prices];
 const entries=await readAccrualDay(day,last_id=>ozon(store,'/v1/finance/accrual/by-day',{date:day,last_id}));
 const finance:Line[]=[],feeCodes:string[]=[],feeOriginals:Record<number,string>={};
 for(const e of entries){
  if(e.currency!=='RUB')throw Error('计费币种非 RUB');
  for(const c of e.charges){
   finance.push([day,shop,c.sku,'',e.id,c.name,c.amount/100,c.amount/100,'AO',e.serial]);
   if(c.originalName)feeOriginals[feeCodes.length]=c.originalName;
   feeCodes.push(c.code??'');
  }
 }
 const feeNames:Record<string,string>={};
 if(feeCodes.some((code,i)=>code&&!feeOriginals[i])){
  const names=await feeDictionary(store,ticket);
  for(const code of new Set(feeCodes))if(Object.hasOwn(names,code))feeNames[code]=names[code];
 }
 const rows=await fullReport('returns',async cursor=>decodeReportPage('returns',
    await ozon(store,'/v1/returns/list',reportBody('returns',day,day,cursor))));
 const returns=rows.map((r,i):Line=>{
  if(r.review||!r.time||!r.sku||!r.quantity||!r.number)throw Error('退货记录不完整或存在冲突');
  return [r.time,shop,r.sku,r.productName||'',returnType(r.returnType),r.posting,r.returnBarcode,r.quantity,
    returnStatus(r.statusLabel||r.statusCode),r.reason||r.rawReason,null,r.number,i+1];
 });
 return {kind,day,shop,orderLines,finance,returns,storeId:store.id,prices,feeCodes,feeNames,feeOriginals};
}
export type CloudDay=Awaited<ReturnType<typeof collectDay>>;
