import {orderPrice,OrderPriceError,type Posting,type PostingEndpoint} from './cloud-price';
import {safeField,syncReason} from './cloud-diagnostics';
import {ozon} from './ozon';
import {type Store,readState,writeState} from './server';
import {accrualNames} from './fee-rules';
import {readAccrualDay} from './finance-accrual';
import {fullReport,decodeReportPage,reportBody,type ReportRow} from './returns';
import {returnType,returnStatus} from './returns-display';
import {adsCredential,readCampaignDays} from './ads-server';

export type Line=(string|number|null)[];
export type ReturnReview=Pick<ReportRow,'number'|'sku'|'posting'|'time'|'quantity'|'returnType'|'reason'|'returnBarcode'|'review'>&{
 day:string;status:string;
};
type Page={postings:Posting[];has_next?:boolean;next_cursor?:string;cursor?:string};
const limit=100;
async function fromEndpoint<T>(path:string,read:()=>Promise<T>){
 try{return await read()}
 catch(error){
  if(error instanceof OrderPriceError)throw error;
  const reason=syncReason(error);
  throw new Error(reason.startsWith(path)?reason:path+' · '+reason);
 }
}

async function orders(store:Store,day:string,endpoint:PostingEndpoint){
 const fbs=endpoint==='/v4/posting/fbs/list';
 const filter={since:day+'T00:00:00+03:00',to:day+'T23:59:59.999+03:00'};
 const prices:string[]=[],rows:Line[]=[],seen=new Set<string>(),visited=new Set<string>();
 let cursor='';
 for(let i=0;i<100;i++){
  const page=await ozon<Page>(store,endpoint,{filter,limit,cursor,sort_dir:'asc',with:{financial_data:true}});
  if(!Array.isArray(page?.postings)||(fbs&&typeof page.has_next!=='boolean'))throw Error('订单响应异常');
  for(const p of page.postings){
   const ref='posting_number='+String(safeField(p?.posting_number)||'未知');
   if(!p?.posting_number||!p.status||!Array.isArray(p.products)||!p.products.length)throw Error(ref+' · 订单不完整');
   if(seen.has(p.posting_number))throw Error(ref+' · 订单分页重复');
   seen.add(p.posting_number);
   if(p.status==='cancelled')continue;
   for(const item of p.products){
    const q=Number(item?.quantity);
    if(!item?.sku||!Number.isSafeInteger(q)||q<=0)throw Error(ref+' · 订单 SKU 或件数无法确认');
    const {unit,cents:total}=orderPrice(store.name,endpoint,p,item,q);
    prices.push(unit);
    rows.push([day,store.name,String(item.sku),item.name||'',p.order_number||p.posting_number,p.posting_number,
      p.status==='delivered'?'已签收':p.status,q,total/100,rows.length+1]);
   }
  }
  const next=fbs?page.cursor:page.cursor||page.next_cursor;
  if(page.has_next===false||(page.has_next==null&&!next&&page.postings.length<limit))return {rows,prices};
  if(!page.postings.length||typeof next!=='string'||!next.trim()||visited.has(next))throw Error('订单分页不完整');
  cursor=next;visited.add(next);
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
 const loadOrders=(path:PostingEndpoint)=>fromEndpoint(path,()=>orders(store,day,path));
 const fbo=await loadOrders('/v3/posting/fbo/list'),fbs=await loadOrders('/v4/posting/fbs/list');
 const orderLines=[...fbo.rows,...fbs.rows],prices=[...fbo.prices,...fbs.prices];
 const accrualPath='/v1/finance/accrual/by-day';
 const entries=await fromEndpoint(accrualPath,()=>readAccrualDay(day,last_id=>ozon(store,accrualPath,{date:day,last_id})));
 const finance:Line[]=[],feeCodes:string[]=[],feeOriginals:Record<number,string>={};
 const settledUnits:Record<number,number>={},financeIssues:Record<number,string>={};
 for(const e of entries){
  if(e.currency!=='RUB')throw Error(accrualPath+' · accrual_id='+safeField(e.serial)+' · total_amount.currency · 计费币种非 RUB');
  for(const c of e.charges){
   finance.push([day,shop,c.sku,'',e.id,c.name,c.amount/100,c.amount/100,'AO',e.serial]);
   if(c.settledUnits!=null)settledUnits[feeCodes.length]=c.settledUnits;
   if(e.unresolvedReason)financeIssues[feeCodes.length]=e.unresolvedReason;
   if(c.originalName)feeOriginals[feeCodes.length]=c.originalName;
   feeCodes.push(c.code??'');
  }
 }
 const feeNames:Record<string,string>={};
 if(feeCodes.some((code,i)=>code&&!feeOriginals[i])){
  const names=await feeDictionary(store,ticket);
  for(const code of new Set(feeCodes))if(Object.hasOwn(names,code))feeNames[code]=names[code];
 }
 const returnPath='/v1/returns/list';
 const rows=await fromEndpoint(returnPath,()=>fullReport('returns',async cursor=>decodeReportPage('returns',
    await ozon(store,returnPath,reportBody('returns',day,day,cursor)))));
 const returns:Line[]=[],returnReviews:ReturnReview[]=[];
 for(const r of rows){
  // Keep conflicting versions for review without counting the same return twice.
  if(r.review||!r.time.trim()){
   returnReviews.push({day,number:r.number,sku:r.sku,posting:r.posting,time:r.time,quantity:r.quantity,
     returnType:r.returnType,status:r.statusLabel||r.statusCode,reason:r.reason||r.rawReason,
     returnBarcode:r.returnBarcode,review:r.review||'缺少物流退货时间'});
   continue;
  }
  if(!r.sku||!r.quantity||!r.number)throw Error(returnPath+' · 退货记录不完整');
  returns.push([r.time,shop,r.sku,r.productName||'',returnType(r.returnType),r.posting,r.returnBarcode,r.quantity,
    returnStatus(r.statusLabel||r.statusCode),r.reason||r.rawReason,null,r.number,returns.length+1]);
 }
 return {kind,day,shop,orderLines,finance,returns,returnReviews,storeId:store.id,prices,feeCodes,feeNames,feeOriginals,settledUnits,financeIssues};
}
export type CloudDay=Awaited<ReturnType<typeof collectDay>>;
