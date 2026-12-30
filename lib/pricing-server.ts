import {sellerJson,recordPriceReuse} from './ozon-request-server';
import {OzonRateLimitError,OzonEndpointBusy,priceObservationAt} from './ozon-request';
import type {PlatformPrice} from './price-update-engine';
import {reconcileStorePriceUpdates,priceUpdateStatus} from './price-update-server';
import {validateManufacturerPrices,type ManufacturerPrice} from './manufacturer-price';
import {downloadProductReport,ReportFileUnavailable} from './product-report-download';
import {priceReportLease,readState,writeState,removeState,stateRange,mergeFeeStates,putStateBatch,finishPriceSync,discountRecords,type Store} from './server';
import {checkModels,discountSeries,type SheetModel} from './sheet-profit';
import {apiFeeDefaults,checkFeeRecords,type FeeRecord} from './profit';
import {websiteRows,positivePrice,defaultAlertPercent,validAlertPercent,type PriceRow} from './pricing';

type Snapshot={at:string;priceScanStartedAt?:string;reportStartedAt?:string;promoAt?:string;siteAt?:string|null; rows:PriceRow[]};
type Checkpoint={startedAt:number;cursor:string|null;seen:string[];count:number};
type Job={code:string;at:number;nextCheckAt?:number;checks?:number;file?:string;urlRefreshes?:number;checkpoint?:Checkpoint;readRetries?:number};
class InvalidWebsiteReport extends Error {}
class ReportNotReady extends Error {}
function transientReportRead(e:unknown){
  return e instanceof ReportNotReady||e instanceof Error&&(
    ['TimeoutError','AbortError','TypeError'].includes(e.name)||
    /HTTP 5\d\d\b|网络连接失败或超时/.test(e.message));
}
type DraftRow=PriceRow&{identity?:{productId:string;sku?:string}};
type SyncError={at:string;message:string;stage?:string;retryAt?:number;rateLimited?:boolean;endpoint?:string;autoRetryAt?:number;limitCount?:number};
const halfHour=30*60*1000;
const unfinishedJobLifetime=4*halfHour;
const siteTime=(s:Snapshot|null|undefined)=>s?.siteAt===null?null:s?.at??null;
const nextAutomaticSync=(s:Snapshot)=>(Date.parse(s.reportStartedAt??siteTime(s)??'')||0)+halfHour;
function latestPromoError(s:Snapshot|null,error:SyncError|null){
  if(!s||!error||error.retryAt&&error.retryAt>Date.now())return error;
  return Date.parse(error.at)<Date.parse(s.promoAt??s.at)?null:error;
}
const reportCreate='/v1/report/products/create',reportInfo='/v1/report/info',priceList='/v5/product/info/prices';
const iso=(ms:number)=>new Date(ms).toISOString();
const pending=(at:number,reused=false)=>({pending:true,nextCheckAt:iso(at),reused});
type Target={offer:string; amount:number; currency:string};
const prefix=(s:Store)=>'price-target:'+s.client_id+':';
const snapshotKey=(s:Store)=>'price-snapshot:'+s.client_id;
const costPrefix=(s:Store)=>'price-cost:'+s.client_id+':';
const manufacturerPrefix=(s:Store)=>'manufacturer-price:'+s.client_id+':';
export async function saveManufacturerPrices(store:Store,raw:unknown){
  const snapshot=await readState<Snapshot>(snapshotKey(store));
  const records=validateManufacturerPrices(raw,snapshot?.rows??[]);
  await putStateBatch(records.map(value=>({key:manufacturerPrefix(store)+encodeURIComponent(value.offer),value})));
  return {records,count:records.length};
}

export async function priceView(store:Store) {
  const [snapshot,targets,costs,models,percent,syncError,job]=await Promise.all([readState<Snapshot>(snapshotKey(store)),stateRange<Target>(prefix(store)),stateRange<FeeRecord>(costPrefix(store)),stateRange<SheetModel>('sheet-model:'+store.client_id+':'),readState<number>('price-alert-percent:'+store.client_id),readState<SyncError>('price-sync-error:'+store.client_id),readState<Job>('price-job:'+store.client_id)]);
  const pendingPrices=(await stateRange<{offer:string;jobId:string}>('price-write-fence:'+store.client_id+':')).map(r=>r.offer);
  const manufacturerPrices=(await stateRange<ManufacturerPrice>(manufacturerPrefix(store))).filter(r=>typeof r.amount==='number'&&r.amount>0);
  const priceUpdates=await priceUpdateStatus(store);
  const promoError=latestPromoError(snapshot,await readState<SyncError>('promo-sync-error:'+store.client_id));
  const active=[promoError,syncError].find(e=>e?.rateLimited&&(e.retryAt??0)>Date.now());
  const failed=[promoError,syncError].find(e=>e&&!e.rateLimited);
  const issue=active??failed;
  const issueStage=issue?(issue.stage??(issue===promoError||issue.endpoint===priceList?'促销价读取':'网站价报表')):null;
  const syncState=active?'rate_limited':failed?'error':job?'syncing':promoError||syncError?'cached':snapshot?'ok':'idle';
  const promoRetryAt=Math.max(promoError?.retryAt??0,syncError?.endpoint===priceList?syncError.retryAt??0:0);
  return {priceUpdates,manufacturerPrices,snapshot,syncState,issueStage,siteAt:siteTime(snapshot),promoAt:snapshot?.promoAt??snapshot?.at??null,
    promoRetryAt:promoRetryAt>Date.now()?iso(promoRetryAt):null,
    retryAt:active?.retryAt?iso(active.retryAt):null,syncError:active?.message??failed?.message??null,targets,costs,models,pendingPrices,alertPercent:validAlertPercent(percent)?percent:defaultAlertPercent};
}
export async function cachedPriceItems(store:Store,offers:string[]){
  const wanted=new Set(offers);
  const [snapshot,priceUpdates,fences]=await Promise.all([readState<Snapshot>(snapshotKey(store)),priceUpdateStatus(store,offers),stateRange<{offer:string}>('price-write-fence:'+store.client_id+':')]);
  return {rows:(snapshot?.rows??[]).filter(r=>wanted.has(r.offer)),priceUpdates,pendingPrices:fences.filter(r=>wanted.has(r.offer)).map(r=>r.offer)};
}
export async function savePriceAlertPercent(store:Store, percent:unknown) {
  if (!validAlertPercent(percent)) throw new Error('阈值须在 0.01% 到 100% 之间，最多两位小数');
  await writeState('price-alert-percent:'+store.client_id,percent);
  return {alertPercent:percent};
}
export async function saveModels(store:Store,raw:unknown){
  const snapshot=await readState<Snapshot>(snapshotKey(store));
  const models=checkModels(raw,snapshot?.rows??[]);
  await mergeFeeStates(models.map(value=>({key:'sheet-model:'+store.client_id+':'+encodeURIComponent(value.offer),value})),true);
  return {count:models.length};
}
export async function priceHistory(store:Store,offer:string,params:URLSearchParams){
  const days=Number(params.get('days')??30),before=params.get('before')||'\uffff';
  if(!offer||![0,7,30,90].includes(days)||(before!=='\uffff'&&!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(before)))throw new Error('历史记录筛选无效');
  const from=days?new Date(Date.now()-days*86400000).toISOString():'';
  const points=await discountRecords(store.client_id,offer,from,before);
  if(!points.length&&before==='\uffff'){
    const s=await readState<Snapshot>(snapshotKey(store)),r=s?.rows.find(row=>row.offer===offer);
    if(s&&s.at>=from&&r?.site&&r.promo&&r.siteCurrency&&r.siteCurrency===r.promoCurrency)points.push({at:s.at,site:r.site,promo:r.promo,currency:r.siteCurrency});
  }
  return {points:discountSeries(points).slice(0,50),before:points.length>50?points[49].at:null};
}
export async function saveCosts(store:Store,raw:unknown){
  const snapshot=await readState<Snapshot>(snapshotKey(store));
  const records=checkFeeRecords(raw,snapshot?.rows??[]);
  await mergeFeeStates(records.map(value=>({key:costPrefix(store)+encodeURIComponent(value.offer),value})));
  return {count:records.length};
}
export async function savePriceTarget(store:Store,offer:string,amount:unknown,currency:unknown) {
  if(typeof offer!=='string'||!offer.trim())throw new Error('货号无效');
  const key=prefix(store)+encodeURIComponent(offer);
  if(amount===null){await removeState(key);return;}
  if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||amount>1e10||Number(amount.toFixed(2))!==amount) throw new Error('目标价须为正数，最多两位小数');
  const snapshot=await readState<Snapshot>(snapshotKey(store));
  const row=snapshot?.rows.find(r=>r.offer===offer);
  if(!row?.siteCurrency||row.siteCurrency!==currency) throw new Error('请同步并核对货号币种后再保存');
  await writeState(key,{offer,amount,currency});
}

async function collectPrices(store:Store,job:Job,source:string,renew:()=>Promise<void>,onScan:()=>void) {
  const stagePrefix='price-stage:'+store.client_id+':'+encodeURIComponent(job.code)+':';
  const draft=new Map<string,DraftRow>();
  const checkpoint=job.checkpoint,seen=new Set(checkpoint?.seen??[]);
  if(checkpoint){
    for(const chunk of await stateRange<DraftRow[]>(stagePrefix))for(const row of chunk)draft.set(row.offer,row);
    if(draft.size!==checkpoint.count)throw new Error('报表暂存记录不完整，请重新生成报表');
  }else{
    const text=await downloadProductReport(job.file!,store,source);
    let sites:ReturnType<typeof websiteRows>;
    try{sites=websiteRows(text);}
    catch(e){throw new InvalidWebsiteReport(e instanceof Error?e.message:'商品报告无法解析');}
    if(!sites.size||![...sites.values()].some(r=>r.site!=null))
      throw new InvalidWebsiteReport('商品报告未返回有效网站价，已保留上次数据');
    for(const [offer,site] of sites)draft.set(offer,{offer,...site,base:null,promo:null,promoCurrency:''});
  }
  const startedAt=checkpoint?.startedAt??Date.now();
  let cursor=checkpoint?checkpoint.cursor:'';
  async function saveProgress(){
    await renew();
    const rows=[...draft.values()],chunks:{key:string;value:unknown}[]=[];
    for(let i=0;i<rows.length;i+=200)chunks.push({key:stagePrefix+String(i/200).padStart(8,'0'),value:rows.slice(i,i+200)});
    chunks.push({key:'price-job:'+store.client_id,value:{...job,checkpoint:{startedAt,cursor,seen:[...seen],count:rows.length}}});
    await putStateBatch(chunks);
  }
  while(cursor!==null){
    await renew();
    let page;
    onScan();
    try{page=await sellerJson(store,priceList,{cursor,filter:{visibility:'ALL'},limit:1000},source);}
    catch(e){if(e instanceof OzonRateLimitError||e instanceof OzonEndpointBusy)await saveProgress();throw e;}
    if(!Array.isArray(page.items))throw new Error('促销价格接口返回异常');
    const priceCheckedAt=iso(priceObservationAt(page));
    for(const item of page.items){
      const offer=String(item.offer_id??'').trim();
      const existing=draft.get(offer);
      if(!offer||existing?.identity)throw new Error('促销价格货号缺失或重复');
      const promoCurrency=String(item.price?.currency_code||'').toUpperCase();
      const base=positivePrice(item.price?.price),promo=positivePrice(item.price?.marketing_seller_price);
      draft.set(offer,{offer,site:existing?.site??null,siteCurrency:existing?.siteCurrency??'',base,promo,promoCurrency,priceCheckedAt,apiFees:apiFeeDefaults(item.commissions,item.acquiring,promoCurrency),
        identity:{productId:String(item.product_id??''),sku:item.sku?String(item.sku):undefined}});
    }
    cursor=page.items.length&&page.cursor?String(page.cursor):null;
    if(cursor&&seen.has(cursor))throw new Error('促销价格分页游标重复');
    if(cursor)seen.add(cursor);
  }
  const evidence=new Map<string,PlatformPrice>();
  const rows=[...draft.keys()].sort().map(offer=>{
    const {identity,...row}=draft.get(offer)!;
    if(identity)evidence.set(offer,{offer,...identity,observedAt:row.priceCheckedAt?Date.parse(row.priceCheckedAt):startedAt,base:row.base??null,promo:row.promo,currency:row.promoCurrency});
    return row;
  });
  if(!evidence.size)throw new Error('促销价接口未返回商品，已保留上次价格');
  return {rows,evidence:{startedAt,prices:evidence},saveProgress};
}

// Report and price pages form one publication. A targeted check for pending
// writes remains independent and must not publish a store-wide promo snapshot.
export async function syncPriceCycle(store:Store,source:string,continuation=false){
  const result=await syncPrices(store,source==='manual'&&!continuation,source,continuation);
  if(source!=='manual'&&!result.pending&&!('scanAttempted' in result)&&
      (('error' in result&&result.error)||('reused' in result&&result.reused))){
    await reconcileStorePriceUpdates(store,source);
  }
  return result;
}

export async function syncPrices(store:Store,force=false,source=force?'manual':'poll',continuation=false,freshSince?:number) {
  let scanAttempted=false;
  let reading:Job|undefined;
  let stage='网站价报表创建';
  const key='price-job:'+store.client_id,errorKey='price-sync-error:'+store.client_id;
  const reuse=(endpoint:string)=>recordPriceReuse(store.client_id,endpoint,source);
  // A D1 lease covers report creation, status reads and snapshot publication, across all tabs and Workers.
  const lease=await priceReportLease(store.client_id);
  if(!lease){
    const current=await readState<Job>(key);
    await reuse(current?(current.file?priceList:reportInfo):reportCreate);
    return pending(Math.max(Date.now()+15000,current?.nextCheckAt??0),true);
  }
  try{
    const now=Date.now();
    const [previousError,job]=await Promise.all([readState<SyncError>(errorKey),readState<Job>(key)]);
    if(!job&&source!=='manual'&&previousError?.endpoint===reportCreate&&(previousError.autoRetryAt??0)>now){
      await reuse(reportCreate);
      return {pending:false,reused:true};
    }
    if(previousError?.rateLimited&&(previousError.retryAt??0)>now){
      await reuse(previousError.endpoint??(job?(job.file?priceList:reportInfo):reportCreate));
      return {pending:false,rateLimited:true,error:previousError.message,retryAt:iso(previousError.retryAt!),reused:true};
    }
    if(!force&&previousError&&!previousError.rateLimited&&now-Date.parse(previousError.at)<halfHour)return {pending:false,error:previousError.message};
    if(!job&&!force){
      const cached=await readState<Snapshot>(snapshotKey(store));
      // A late waiter must not create a second report after another tab finished.
      if(cached&&(freshSince===undefined?(continuation||now+1000<nextAutomaticSync(cached)):
        Date.parse(cached.reportStartedAt??'')>=freshSince&&Date.parse(cached.priceScanStartedAt??'')>=freshSince)){
        await reuse(reportCreate);
        return {pending:false,reused:true};
      }
    }
    if(job&&(job.nextCheckAt??0)>now){
      await reuse(job.file?priceList:reportInfo);
      return pending(job.nextCheckAt!,true);
    }
    // Expiration applies only to abandoned work, never to a new manual click.
    if(!job||now-job.at>=unfinishedJobLifetime){
      if(job)await removeState(key);
      const created=await sellerJson<import('./seller-types').ReportResult>(store,reportCreate,{language:'RU',visibility:'ALL'},source);
      if(!created.result?.code)throw new Error('商品报告未返回任务编号');
      const at=Date.now(),nextCheckAt=at+15000;
      await writeState(key,{code:created.result.code,at,nextCheckAt,checks:0});
      if(previousError)await removeState(errorKey);
      return pending(nextCheckAt);
    }
    let file=job.file;
    if(!file){
      stage='网站价报表查询';
      reading=job;
      const {result}=await sellerJson<import('./seller-types').ReportResult>(store,reportInfo,{code:job.code},source);
      if(result?.status==='success'&&!result.file)throw new ReportNotReady('报表尚未返回下载地址');
      reading=undefined;
      if(['waiting','processing'].includes(result?.status)){
        const checks=(job.checks??0)+1,nextCheckAt=Date.now()+Math.min(60000,15000*checks);
        await writeState(key,{...job,checks,nextCheckAt,readRetries:0});
        if(previousError)await removeState(errorKey);
        return pending(nextCheckAt);
      }
      if(result?.status!=='success'||typeof result.file!=='string'||!result.file){await removeState(key);throw new Error('商品报告生成失败，请重新同步');}
      file=result.file as string;
      await writeState(key,{...job,file,readRetries:0});
    }
    stage=job.checkpoint?'价格数据恢复':'网站价下载';
    const readyJob={...job,file,readRetries:job.file?job.readRetries:0};
    if(!job.checkpoint)reading=readyJob;
    const {rows,evidence,saveProgress}=await collectPrices(store,readyJob,source,lease.renew,()=>{
      scanAttempted=true;reading=undefined;stage='促销价读取';
    });
    reading=undefined;
    stage='改价核实';
    // Use this read's base sale prices to resolve existing writes. The reconciliation
    // workflow handles missing data and rate limits per item before releasing any fences.
    // Cached prices can be displayed but can never confirm a newer write.
    const verification=await reconcileStorePriceUpdates(store,source,evidence,undefined,lease.renew);
    await lease.renew();
    if(verification.rateLimited){
      await saveProgress();
      const retryAt=verification.retryAt?Date.parse(verification.retryAt):Date.now()+15000;
      const message=verification.error||'已限流，稍后重试';
      await writeState(errorKey,{at:new Date().toISOString(),message,stage,rateLimited:true,retryAt,endpoint:verification.endpoint});
      return {pending:false,rateLimited:true,error:message,retryAt:iso(retryAt),scanAttempted:true};
    }
    stage='价格保存';
    const at=iso(Date.now());
    await finishPriceSync(store.client_id,{at,reportStartedAt:iso(job.at),promoAt:at,
      priceScanStartedAt:iso(evidence.startedAt),rows});
    return {pending:false};
  }catch(e){
    try{await lease.renew();}catch{return pending(Date.now()+15000,true);}
    // Only retry the idempotent status/file reads. Persist the due time
    // before returning, so all tabs see the same backoff and report ID.
    if(reading&&transientReportRead(e)){
      const retries=reading.readRetries??0;
      if(retries<2){
        const nextCheckAt=Date.now()+(retries?60000:20000);
        await writeState(key,{...reading,readRetries:retries+1,nextCheckAt});
        await removeState(errorKey);
        return pending(nextCheckAt);
      }
    }
    if(e instanceof ReportFileUnavailable||e instanceof InvalidWebsiteReport){
      if(e instanceof InvalidWebsiteReport)stage='网站价解析';
      const job=await readState<Job>(key);
      if(job&&!job.urlRefreshes){
        const nextCheckAt=Date.now()+15000;
        await writeState(key,{...job,file:undefined,urlRefreshes:1,readRetries:0,nextCheckAt});
        await removeState(errorKey);
        return pending(nextCheckAt);
      }
      await removeState(key);
    }
    if(e instanceof OzonEndpointBusy)return pending(Date.now()+15000,true);
    const message=e instanceof Error?e.message:'商品报告读取失败';
    const failure:SyncError={at:new Date().toISOString(),message,stage};
    // Keep signed download URLs, credentials, and store data out of Worker logs.
    if(!(e instanceof OzonRateLimitError)||e.sent)
      console.warn('price-sync',stage,e instanceof OzonRateLimitError?'429':message.match(/HTTP (\d{3})/)?.[1]??'read-error');
    if(e instanceof OzonRateLimitError){
      if(e.endpoint===reportCreate){
        const prior=await readState<SyncError>(errorKey);
        const previous=prior?.endpoint===reportCreate?prior.limitCount??0:0;
        failure.limitCount=Math.min(3,previous+Number(e.sent));
        failure.autoRetryAt=Math.max(prior?.autoRetryAt??0,e.retryAt,Date.now()+halfHour*2**failure.limitCount);
      }
      await writeState(errorKey,{...failure,rateLimited:true,retryAt:e.retryAt,endpoint:e.endpoint});
      return {pending:false,rateLimited:true,error:message,retryAt:iso(e.retryAt),...(scanAttempted?{scanAttempted:true}:{})};
    }
    await writeState(errorKey,failure);
    return {pending:false,error:message,...(scanAttempted?{scanAttempted:true}:{})};
  }finally{await lease.release();}
}
