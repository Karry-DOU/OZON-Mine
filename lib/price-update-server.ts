import {sellerStore} from './shop-vault';
import {env} from 'cloudflare:workers';
import {getStores,readState,writeState,stateRange,compareState,persistPriceObservations,type Store} from './server';
import {sellerJson,sellerWrite,recordPriceReuse,OzonEndpointBusy} from './ozon-request-server';
import {readLivePrices} from './price-update-reads';
import {allocatePriceWrites,readPriceBudget,savePriceBudget} from './price-write-budget';
import type {PriceRow} from './pricing';
import {priceEngine,type PriceDeps,type ShopContext,type LivePrice,type WriteResponse,type PriceEvidence,type CheckLease,type PriceWriteDispatch} from './price-update-engine';
import {pricePayload,legacyThrottled,PRICE_CONFIRMATION_TIMEOUT,type PricePlan,type PriceUpdateItem,type PriceState} from './price-update';
import {inRange} from './daily-price';
import {pricePlanCas} from './price-clock-server';
import {accountIdentity,priceAccessFor,scheduledPriceAccess} from './account-permissions-server';
import type {AccountIdentity} from './account-permissions';
import {restrictPriceOperations} from './price-permission-boundary';
const db=()=> (env as unknown as {DB:D1Database}).DB;
const key=(id:string)=>'price-update:'+id;
const fence=(client:string,offer:string)=>'price-write-fence:'+client+':'+encodeURIComponent(offer);
const statusRef=(client:string,offer:string)=>'price-write-status:'+client+':'+encodeURIComponent(offer);
type StatusRef={offer:string;jobId:string;createdAt?:number};
async function readRefs(prefix:string,offers?:string[]):Promise<StatusRef[]>{
  if(!offers)return stateRange<StatusRef>(prefix);
  const keys=JSON.stringify([...new Set(offers)].map(offer=>prefix+encodeURIComponent(offer)));
  const rows=await db().prepare('SELECT value FROM monitor_state WHERE key IN (SELECT value FROM json_each(?))')
    .bind(keys).all<{value:string}>();
  return rows.results.map(row=>JSON.parse(row.value) as StatusRef);
}
export type PriceUpdateStatus={offer:string;jobId:string;state:PriceState;reason:string;target:number|null;submittedTarget?:number;confirmationTarget?:number;refreshedAt?:string;checkedBase?:number|null;checkedInteger?:number|null;checkError?:string;confirmationExpiredAt?:string};
const errorMessage=(e:unknown)=>e&&typeof e==='object'&&'message' in e&&typeof e.message==='string'?e.message.slice(0,1000):'平台未提供具体原因';
export const priceOperator=accountIdentity;
export async function credentialTag(store:Store){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(store.client_id+'\n'+store.api_key));
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
async function storeFor(shop:ShopContext){
  const found=(await getStores()).find(s=>s.enabled&&s.id===shop.id&&s.client_id===shop.clientId);
  const s=found&&await sellerStore(found);
  if(!s||await credentialTag(s)!==shop.credentialTag)throw new Error('店铺凭据已变化，请重新确认');
  return s;
}
async function context(id:string):Promise<ShopContext|undefined>{
  const found=(await getStores()).find(s=>s.enabled&&s.id===id);if(!found?.sellerConfigured)return;
  const store=await sellerStore(found);
  const [snapshot,targets,fences]=await Promise.all([
    readState<{at:string;rows:PriceRow[]}>('price-snapshot:'+store.client_id),
    stateRange<{offer:string;amount:number;currency:string}>('price-target:'+store.client_id+':'),
    stateRange<{offer:string;jobId:string}>('price-write-fence:'+store.client_id+':'),
  ]);
  return {id,name:store.name,clientId:store.client_id,credentialTag:await credentialTag(store),rows:snapshot?.rows||[],
    targets:new Map(targets.map(t=>[t.offer,JSON.stringify(t)])),fences:new Set(fences.map(f=>f.offer))};
}
async function live(shop:ShopContext,offers:string[],source='manual-check',renew?:()=>Promise<void>){
  const store=await storeFor(shop);
  return readLivePrices(offers,async(path,body)=>{await renew?.();return sellerJson(store,path,body,source);});
}
async function persistLive(shop:ShopContext,prices:Map<string,LivePrice>){
  await persistPriceObservations(shop.clientId,[...prices.values()].flatMap(p=>p.observedAt===undefined?[]:[{
    offer:p.offer,base:p.base,promo:p.promo,promoCurrency:p.currency,priceCheckedAt:new Date(p.observedAt).toISOString(),
    site:null,siteCurrency:'',
  }]));
}
async function claim(plan:PricePlan){
  const ready=plan.items.filter(r=>r.state==='ready');
  try{
    for(let i=0;i<ready.length;i+=40){
      // Latest-submission reference survives fence release; the row can keep showing unresolved history.
      await db().batch(ready.slice(i,i+40).flatMap(r=>{
        const value=JSON.stringify({offer:r.offer,jobId:plan.id,createdAt:plan.startedAt??plan.createdAt}),at=new Date().toISOString();
        return [db().prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)').bind(fence(r.clientId,r.offer),value,at),
          db().prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(statusRef(r.clientId,r.offer),value,at)];
      }));
    }
  }catch{await release(plan,ready);throw new Error('所选商品有其他改价任务尚未完成');}
}
async function release(plan:PricePlan,items:PriceUpdateItem[]){
  for(let i=0;i<items.length;i+=80){
    await db().batch(items.slice(i,i+80).map(r=>db().prepare("DELETE FROM monitor_state WHERE key=? AND json_extract(value,'$.jobId')=?").bind(fence(r.clientId,r.offer),plan.id)));
  }
}
async function send(shop:ShopContext,items:PriceUpdateItem[],dispatch?:PriceWriteDispatch):Promise<WriteResponse>{
  const store=await storeFor(shop);
  if(!dispatch)return {kind:'not-sent',reason:'缺少本次提交记录'};
  let response:Response;
  try{
    // Exactly one attempt. Automatic retries are unsafe for an ambiguous price write.
    response=await sellerWrite(store,'/v1/product/import/prices',async()=>{
      try{
        if(items.some(i=>i.range)){
          const job=await readState<PricePlan>(key(dispatch.jobId));
          const rule=job?.dailyParent?await readState<PricePlan>(key(job.dailyParent)):null;
          if(!rule?.daily||rule.status!=='scheduled'||rule.owner!==job?.owner||
             items.some(i=>!rule.items.some(a=>a.state==='ready'&&a.key===i.key&&a.sku===i.sku&&a.productId===i.productId&&
               a.clientId===i.clientId&&a.currency===i.currency&&a.savedTarget===i.savedTarget&&inRange(i.target,a.range))))
            throw new Error('每日规则已停用或价格超出允许范围');
        }
        const ids=[...new Set(items.map(item=>item.productId))];
        const {history,byKey}=await readPriceBudget(db(),store.client_id,ids,dispatch.jobId,Date.now());
        const {allowed,blocked}=allocatePriceWrites(items,history,Date.now());
        await dispatch.skipBlocked(blocked);
        if(!allowed.length)throw new Error('该批商品已达每小时改价上限');
        const payload=pricePayload(allowed);
        const dispatchAt=Date.now();
        await savePriceBudget(db(),store.client_id,allocatePriceWrites(allowed,history,dispatchAt).next,byKey,dispatchAt);
        return payload;
      }catch(e){throw Object.assign(new Error(errorMessage(e)),{sent:false});}
    },'confirm');
  }catch(e){
    const err=e as Error&{status?:number;sent?:boolean};
    if(err.sent===false)return {kind:'not-sent',reason:err.message+'。本次未发送改价，可重新预览'};
    if(err.status===429)return {kind:'uncertain',reason:err.message};
    return {kind:'uncertain',reason:'网络失败或超时，等待核实平台销售价'};
  }
  let body:unknown;try{body=await response.json();}catch{}
  if(response.ok)return {kind:'result',data:body};
  const reason='HTTP '+response.status+' · '+errorMessage(body);
  return {kind:response.status>=400&&response.status<500&&response.status!==408&&response.status!==429?'rejected':'uncertain',reason};
}

// Owner-token leases are shared by manual checks, report sync and post-submit readback.
// A late Worker must never release a newer Worker's lease for this plan/store.
async function acquireCheck(plan:PricePlan,storeId:string,source:string){
  const k='price-check-lease:'+JSON.stringify([plan.id,storeId]),now=Date.now();
  const owner=crypto.randomUUID(),leaseMs=5*60000;
  const value=JSON.stringify({owner,until:now+leaseMs});
  const result=await db().prepare(`INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
    WHERE json_extract(monitor_state.value,'$.until')<=?`).bind(k,value,new Date(now).toISOString(),now).run();
  if(!result.meta.changes){
    const client=plan.items.find(item=>item.storeId===storeId)?.clientId;
    if(client)await recordPriceReuse(client,'price-reconciliation',source);
    return null;
  }
  const release:CheckLease=async()=>{
    await db().prepare("DELETE FROM monitor_state WHERE key=? AND json_extract(value,'$.owner')=?").bind(k,owner).run();
  };
  let renewedAt=now;
  release.renew=async()=>{
    const at=Date.now();
    if(at-renewedAt<60000)return;
    const result=await db().prepare(`UPDATE monitor_state SET value=json_set(value,'$.until',?),updated_at=?
      WHERE key=? AND json_extract(value,'$.owner')=? AND json_extract(value,'$.until')>?`)
      .bind(at+leaseMs,new Date(at).toISOString(),k,owner,at).run();
    if(!result.meta.changes)throw new Error('核实任务已由其他页面接续，请稍后查看结果');
    renewedAt=at;
  };
  return release;
}
function priceDeps():PriceDeps{
  return {
    now:Date.now,uuid:()=>crypto.randomUUID(),context,live,persistLive,claim,release,send,acquireCheck,
    read:id=>readState<PricePlan>(key(id)),save:plan=>writeState(key(plan.id),plan),
    cas:pricePlanCas,
    currentOffers:async(plan,storeId)=>{
      const items=plan.items.filter(r=>r.storeId===storeId);
      const current=new Set<string>();
      for(const clientId of new Set(items.map(item=>item.clientId))){
        const offers=items.filter(item=>item.clientId===clientId).map(item=>item.offer);
        const [latest,active]=await Promise.all([
          readRefs('price-write-status:'+clientId+':',offers),readRefs('price-write-fence:'+clientId+':',offers),
        ]);
        const refs=new Map(latest.map(ref=>[ref.offer,ref]));
        // A newer active write always wins; old history must not confirm against its price.
        for(const ref of active)refs.set(ref.offer,ref);
        for(const item of items)if(item.clientId===clientId&&refs.get(item.offer)?.jobId===plan.id)current.add(item.offer);
      }
      return current;
    },
    previousWarnings:async(shop,offers)=>{
      const statuses=await priceUpdateStatus({id:shop.id,client_id:shop.clientId},offers);
      return new Map(statuses.filter(s=>s.state==='expired').map(s=>[s.offer,'上次提交超时未确认，请核对 Ozon 改价记录后确认本次新价格；本次不会重发旧请求']));
    },
  };
}
export function scheduledPriceEngine(owner:string){
  return priceEngine(restrictPriceOperations(priceDeps(),()=>scheduledPriceAccess(owner)));
}
export function priceUpdatesFor(user:AccountIdentity,readOnly=false){
  return priceEngine(restrictPriceOperations(priceDeps(),()=>priceAccessFor(user),readOnly));
}
const orphanKey=(client:string,ref:StatusRef)=>'price-write-orphan:'+client+':'+encodeURIComponent(ref.offer)+':'+encodeURIComponent(ref.jobId);
async function preserveReference(client:string,ref:StatusRef){
  await db().prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO NOTHING')
    .bind(statusRef(client,ref.offer),JSON.stringify(ref),new Date().toISOString()).run();
}
async function repairOrphan(store:Store,ref:StatusRef){
  const now=Date.now(),recordKey=orphanKey(store.client_id,ref);
  const old=await readState<PriceUpdateStatus&{firstSeen:number}>(recordKey);
  const firstSeen=old?.firstSeen??ref.createdAt??now,expired=now-firstSeen>=PRICE_CONFIRMATION_TIMEOUT;
  const reason=expired?'原提交记录无法核实；超过30分钟仍未确认，旧任务占用已解除。请核对 Ozon 改价记录后重新预览确认':'原提交记录无法核实，待核对；不会自动重发';
  const next:PriceUpdateStatus&{firstSeen:number}={offer:ref.offer,jobId:ref.jobId,firstSeen,target:null,state:expired?'expired':'pending',reason,checkError:'原提交记录缺失或与店铺商品不匹配',refreshedAt:new Date(now).toISOString(),...(expired?{confirmationExpiredAt:new Date(now).toISOString()}: {})};
  await writeState(recordKey,next);
  if(expired)await db().prepare("DELETE FROM monitor_state WHERE key=? AND json_extract(value,'$.jobId')=?")
    .bind(fence(store.client_id,ref.offer),ref.jobId).run();
}
/** Batch pending offers across plans. Reuse fresh full-report evidence, fetch only missing identities. */
export async function reconcileStorePriceUpdates(store:Store,source='manual-check',evidence?:PriceEvidence,onlyOffers?:string[],renewSnapshot?:()=>Promise<void>){
  const leases:CheckLease[]=[];
  const renew=async()=>{await renewSnapshot?.();for(const lease of leases)await lease.renew?.();};
  try{
    const [history,fences]=await Promise.all([
      readRefs('price-write-status:'+store.client_id+':',onlyOffers),readRefs('price-write-fence:'+store.client_id+':',onlyOffers),
    ]);
    const latest=new Map(history.map(ref=>[ref.offer,ref]));
    const historyOffers=new Set(latest.keys());
    for(const ref of fences)latest.set(ref.offer,ref);
    const byJob=new Map<string,StatusRef[]>();
    for(const ref of latest.values()){
      const list=byJob.get(ref.jobId)||[];list.push(ref);byJob.set(ref.jobId,list);
    }
    const active=new Map(fences.map(f=>[f.offer,f.jobId]));
    const jobs:{plan:PricePlan;offers:Set<string>;reuse:boolean}[]=[];
    let busy=false;
    for(const [jobId,jobRefs] of byJob){
      await renew();
      const plan=await readState<PricePlan>(key(jobId)),offers=new Set<string>();
      for(const ref of jobRefs){
        if(!historyOffers.has(ref.offer))await preserveReference(store.client_id,ref);
        const item=plan?.items.find(r=>r.storeId===store.id&&r.clientId===store.client_id&&r.offer===ref.offer);
        if(plan&&item&&['stale','cancelled','preview'].includes(plan.status)&&['ready','skipped','failed'].includes(item.state))await release(plan,[item]);
        else if(plan&&item&&['running','done'].includes(plan.status)){
          if(['pending','expired','sending','ready'].includes(item.state)||legacyThrottled(item)||active.get(ref.offer)===jobId)offers.add(ref.offer);
        }
        else await repairOrphan(store,ref);
      }
      if(!plan||!offers.size)continue;
      if(plan.status==='running'&&Date.now()-(plan.startedAt??plan.createdAt)<6*60000){busy=true;continue;}
      const releaseCheck=await acquireCheck(plan,store.id,source);
      if(!releaseCheck){busy=true;continue;}
      leases.push(releaseCheck);
      // Records created during the full snapshot must be checked with a fresh targeted read.
      const reuse=!!evidence&&plan.status==='done'&&plan.finishedAt!==undefined&&evidence.startedAt>plan.finishedAt;
      jobs.push({plan,offers,reuse});
    }
    const batches=new Map<boolean,string[]>();
    for(const job of jobs){
      const list=batches.get(job.reuse)||[];
      list.push(...job.plan.items.filter(item=>item.storeId===store.id&&job.offers.has(item.offer)&&(['pending','expired','sending'].includes(item.state)||legacyThrottled(item))).map(item=>item.offer));
      batches.set(job.reuse,list);
    }
    const loaded=new Map<boolean,Promise<Map<string,LivePrice>>>();
    let checked=0,rateLimited=false,retryAt:number|undefined,error:string|undefined,endpoint:string|undefined;
    for(const {plan,offers,reuse} of jobs){
      await renew();
      const deps:PriceDeps={...priceDeps(),acquireCheck:undefined,
        context:id=>id===store.id?context(id):Promise.resolve(undefined),
        send:async()=>({kind:'rejected',reason:'价格核对流程禁止提交改价'}),
        persistLive:async()=>{},
        live:async(shop,wanted)=>{
          if(!loaded.has(reuse)){
            const fetchBatch=async()=>{
              const current=await storeFor(shop);
              const prices=await readLivePrices(batches.get(reuse)!, async(path,body)=>{await renew();return sellerJson(current,path,body,source);},reuse?evidence!.prices:undefined);
              if(reuse)await recordPriceReuse(shop.clientId,'/v5/product/info/prices',source);
              else await persistLive(shop,prices);
              return prices;
            };
            loaded.set(reuse,fetchBatch().catch((cause:unknown)=>{
              const failure=cause as Error&{status?:number;retryAt?:number};
              error=errorMessage(cause);
              if(cause instanceof OzonEndpointBusy)busy=true;
              if(failure?.status===429){
                rateLimited=true;
                if(cause instanceof Error&&'endpoint' in cause&&typeof cause.endpoint==='string')endpoint=cause.endpoint;
                if(Number.isFinite(failure.retryAt))retryAt=Math.max(retryAt??0,failure.retryAt!);
              }
              throw cause;
            }));
          }
          const prices=await loaded.get(reuse)!;
          return new Map(wanted.filter(offer=>prices.has(offer)).map(offer=>[offer,prices.get(offer)!]));
        },
      };
      await priceEngine(deps).refresh(plan.id,plan.owner,store.id,{source,offers,renew});checked+=offers.size;
    }
    return {busy,checked,rateLimited,retryAt:retryAt?new Date(retryAt).toISOString():undefined,error,endpoint};
  }finally{for(const releaseCheck of leases)await releaseCheck();}
}
/** Only public business fields are returned; never expose credentials or the plan's account identity. */
export async function priceUpdateStatus(store:Pick<Store,'id'|'client_id'>,offers?:string[]):Promise<PriceUpdateStatus[]>{
  const [refs,fences]=await Promise.all([
    readRefs('price-write-status:'+store.client_id+':',offers),readRefs('price-write-fence:'+store.client_id+':',offers),
  ]);
  const byOffer=new Map(refs.map(r=>[r.offer,r]));
  for(const ref of fences)if(!offers||offers.includes(ref.offer))byOffer.set(ref.offer,ref);
  const plans=new Map<string,PricePlan|null>();
  for(const id of new Set([...byOffer.values()].map(r=>r.jobId)))plans.set(id,await readState<PricePlan>(key(id)));
  return Promise.all([...byOffer.values()].map(async ref=>{
    const plan=plans.get(ref.jobId),item=plan?.items.find(r=>r.storeId===store.id&&r.clientId===store.client_id&&r.offer===ref.offer);
    if(item&&plan&&['running','done'].includes(plan.status)){
      const {offer,state,reason,target,submittedTarget,confirmationTarget,refreshedAt,checkedBase,checkedInteger,checkError,confirmationExpiredAt}=item;
      return {offer,jobId:ref.jobId,state,reason,target,submittedTarget,confirmationTarget,refreshedAt,checkedBase,checkedInteger,checkError,confirmationExpiredAt};
    }
    if(item&&plan&&['stale','cancelled','preview'].includes(plan.status)&&['ready','skipped','failed'].includes(item.state)){
      return {offer:item.offer,jobId:ref.jobId,state:'skipped' as const,target:item.target,reason:'预览已取消或失效，未向平台提交改价'};
    }
    const orphan=await readState<PriceUpdateStatus>(orphanKey(store.client_id,ref));
    return orphan??{offer:ref.offer,jobId:ref.jobId,state:'pending' as const,target:null,reason:'原提交记录待核实，请重新核对',checkError:'原提交记录不可用'};
  }));
}
async function ownedPlan(id:string,owner:string){
  const plan=await readState<PricePlan>(key(id));
  if(!plan||plan.owner!==owner)throw new Error('FORBIDDEN');
  return plan;
}
export async function rememberPricePlan(owner:string,id:string){
  await writeState('price-update-latest:'+owner,{id});
  const indexKey='price-update-history:'+owner;
  for(let attempt=0;attempt<3;attempt++){
    const old=await readState<string[]>(indexKey);
    if(await compareState(indexKey,[id,...(old||[]).filter(v=>v!==id)].slice(0,40),old))break;
  }
}
export async function latestPricePlan(owner:string){
  const latest=await readState<{id:string}>('price-update-latest:'+owner);
  return latest?ownedPlan(latest.id,owner):null;
}

export async function recentPricePlans(owner:string){
  const ids=await readState<string[]>('price-update-history:'+owner)||[];
  const plans=await Promise.all(ids.map(id=>ownedPlan(id,owner).catch(()=>null)));
  return plans.filter((p):p is PricePlan=>!!p&&(p.status==='running'||p.status==='done')).slice(0,20);
}
