import {approvedRanges,inRange} from './daily-price.ts';
import {validDue,PRICE_CLOCK_GRACE} from './price-clock.ts';
import {batches,skipReason,sameCalculation,pickKey,parsePriceResults,legacyThrottled,PRICE_SELECTION_LIMIT,PRICE_CONFIRMATION_TIMEOUT,type PricePick,type PricePlan,type PriceUpdateItem} from './price-update.ts';
import type {PriceRow} from './pricing.ts';
import {integerSalePrice,roundSalePrice,SALE_PRICE_ROUNDING} from './price-rounding.ts';

export type ShopContext={id:string;name:string;clientId:string;credentialTag:string;rows:PriceRow[];targets:Map<string,string>;fences:Set<string>};
export type LivePrice={offer:string;sku:string;productId:string;promo:number|null;base:number|null;currency:string;observedAt?:number};
export type PlatformPrice=Omit<LivePrice,'sku'>&{sku?:string};
export type PriceEvidence={startedAt:number;prices:Map<string,PlatformPrice>};
export type WriteResponse={kind:'result';data:unknown}|{kind:'rejected'|'uncertain'|'not-sent';reason:string};
type RefreshOptions={source?:string;offers?:ReadonlySet<string>;renew?:()=>Promise<void>};
export type CheckLease=(()=>Promise<void>)&{renew?:()=>Promise<void>};
export type PriceWriteDispatch={jobId:string;skipBlocked:(items:Map<string,number>)=>Promise<void>};
export type PriceDeps={
  now:()=>number;uuid:()=>string;
  context:(id:string)=>Promise<ShopContext|undefined>;
  live:(shop:ShopContext,offers:string[],source?:string,renew?:()=>Promise<void>)=>Promise<Map<string,LivePrice>>;
  acquireCheck?:(plan:PricePlan,storeId:string,source:string)=>Promise<null|CheckLease>;
  previousWarnings?:(shop:ShopContext,offers:string[])=>Promise<Map<string,string>>;
  currentOffers?:(plan:PricePlan,storeId:string)=>Promise<Set<string>>;
  persistLive:(shop:ShopContext,live:Map<string,LivePrice>)=>Promise<void>;
  read:(id:string)=>Promise<PricePlan|null>;save:(plan:PricePlan)=>Promise<void>;
  cas:(next:PricePlan,old:PricePlan)=>Promise<boolean>;
  claim:(plan:PricePlan)=>Promise<void>;release:(plan:PricePlan,items:PriceUpdateItem[])=>Promise<void>;
  send:(shop:ShopContext,items:PriceUpdateItem[],dispatch?:PriceWriteDispatch)=>Promise<WriteResponse>;
};
export class PriceChanged extends Error{constructor(message='价格、目标或商品信息已变化，请刷新列表并重新预览确认'){super(message);this.name='PriceChanged';}}
function validPicks(raw:unknown):PricePick[]{
  if(!Array.isArray(raw)||!raw.length||raw.length>PRICE_SELECTION_LIMIT)throw new Error('每次请选择 1–'+PRICE_SELECTION_LIMIT+' 件商品');
  const keys=new Set<string>();
  return raw.map(p=>{
    if(!p||typeof p.storeId!=='string'||!p.storeId||p.storeId.length>100||typeof p.offer!=='string'||p.offer.length>500
      ||typeof p.siteCurrency!=='string'||typeof p.promoCurrency!=='string'
      ||!['site','promo','target','required'].every(k=>p[k]===null||(typeof p[k]==='number'&&Number.isFinite(p[k]))))throw new Error('商品选择格式无效');
    const key=pickKey(p.storeId,p.offer);if(keys.has(key))throw new Error('请勿重复选择同一店铺商品');keys.add(key);
    return {storeId:p.storeId,offer:p.offer,site:p.site,promo:p.promo,siteCurrency:p.siteCurrency,promoCurrency:p.promoCurrency,target:p.target,required:p.required};
  });
}
export function priceEngine(d:PriceDeps){
  async function owned(id:string,owner:string){
    if(typeof id!=='string'||!id||id.length>100)throw new Error('操作编号无效');
    const plan=await d.read(id);if(!plan||plan.owner!==owner)throw new Error('FORBIDDEN');return plan;
  }
  async function preview(raw:unknown,owner:string,timed=false,daily=false){
    const picks=validPicks(raw),items:PriceUpdateItem[]=[];
    for(const id of new Set(picks.map(p=>p.storeId))){
      const subset=picks.filter(p=>p.storeId===id),shop=await d.context(id);
      let live=new Map<string,LivePrice>(),error='';
      const eligible=subset.filter(p=>!skipReason(p,timed&&daily)&&!shop?.fences.has(p.offer));
      if(shop&&eligible.length){
        for(const p of eligible)if(!sameCalculation(p,shop.rows.find(r=>r.offer===p.offer)))throw new PriceChanged();
        try{live=await d.live(shop,eligible.map(p=>p.offer),'preview');}
        catch(e){error='无法核对商品身份和当前售价：'+(e as Error).message;}
      }
      let changed=false;
      const previousWarnings=shop&&d.previousWarnings?await d.previousWarnings(shop,subset.map(p=>p.offer)):new Map<string,string>();
      for(const p of subset){
        const l=live.get(p.offer);
        let reason=skipReason(p,timed&&daily);
        if(!shop)reason='店铺不存在、已停用或无操作权限';
        if(!reason&&shop?.fences.has(p.offer))reason='该商品上次改价仍待同步，请先刷新改价结果';
        if(!reason&&error)reason=error;
        if(!reason&&(!l?.productId||!l.sku))reason='无法确认该店铺商品的 SKU / 商品 ID，未提交';
        if(!reason&&(l?.currency!==p.promoCurrency||l?.promo!==p.promo))changed=true;
        items.push({key:pickKey(id,p.offer),storeId:id,storeName:shop?.name||id,clientId:shop?.clientId||'',credentialTag:shop?.credentialTag||'',
          offer:p.offer,sku:l?.sku||'',productId:l?.productId||'',current:p.promo,currentSale:l?.currency===p.promoCurrency?l.base:null,target:p.required,currency:p.promoCurrency,
          delta:integerSalePrice(p.required)&&roundSalePrice(p.promo)!==null?p.required-roundSalePrice(p.promo)!:null,
          state:reason?'skipped':'ready',reason:reason||previousWarnings.get(p.offer)||'',accepted:false,pick:p,savedTarget:shop?.targets.get(p.offer)||'null'});
      }
      if(changed&&shop){await d.persistLive(shop,live);throw new PriceChanged('平台售价已变化，已定向刷新相关商品；请重新预览确认');}
    }
    const plan:PricePlan={id:d.uuid(),owner,createdAt:d.now(),expiresAt:d.now()+15*60000,status:'preview',...(timed?{timedPreview:true,...(daily?{dailyPreview:true}:{})}:{}),items,roundingRule:SALE_PRICE_ROUNDING};
    await d.save(plan);return plan;
  }
  async function schedule(id:string,owner:string,at:number,daily=false,ranges?:unknown){
    const old=await owned(id,owner);
    if(daily!==!!old.dailyPreview)throw new PriceChanged('改价频率已变化，请重新预览');
    if(old.status==='scheduled'&&old.scheduledAt===at)return old;
    if(!old.timedPreview||old.status!=='preview'||d.now()>old.expiresAt)throw new PriceChanged('预览已失效，请重新预览');
    if(!validDue(at,d.now()))throw new Error('请选择未来的北京时间整点');
    const ready=old.items.filter(r=>r.state==='ready');
    if(!ready.length)throw new Error('没有可定时改价的商品');
    if(old.roundingRule!==SALE_PRICE_ROUNDING||ready.some(r=>!integerSalePrice(r.target)||r.currentSale==null||!(r.currentSale>0)))
      throw new PriceChanged('提交价或当前销售价无效，请同步价格后重新预览');
    for(const batch of batches(ready)){
      const shop=await d.context(batch[0].storeId);
      if(!shop||batch.some(r=>shop.clientId!==r.clientId||shop.credentialTag!==r.credentialTag||shop.fences.has(r.offer)
        ||(shop.targets.get(r.offer)||'null')!==r.savedTarget||!sameCalculation(r.pick,shop.rows.find(p=>p.offer===r.offer))))throw new PriceChanged();
    }
    if(!validDue(at,d.now())||d.now()>old.expiresAt)throw new PriceChanged('计划时间或预览已过期，请重新预览');
    const next:PricePlan={...old,scheduledAt:at,status:'scheduled',...(daily?{daily:true,items:approvedRanges(old.items,ranges)}:{})};
    if(!await d.cas(next,old))throw new PriceChanged('该预览已处理，或同商品同一整点已有计划，请检查定时记录');
    return next;
  }
  async function cancelSchedule(id:string,owner:string){
    const old=await owned(id,owner);
    if(old.status==='cancelled'&&old.scheduledAt)return old;
    if(old.status!=='scheduled')throw new Error('计划已开始或已结束，请查看结果');
    const next:PricePlan={...old,status:'cancelled',finishedAt:d.now(),items:old.items.map(r=>r.state==='ready'?{...r,state:'skipped',reason:'定时计划已取消，未发送'}:r)};
    if(!await d.cas(next,old))throw new Error('计划状态已变化，请刷新记录');
    return next;
  }
  async function commit(id:string,owner:string){return execute(id,owner,false);}
  async function runScheduled(id:string,owner:string){return execute(id,owner,true);}
  async function execute(id:string,owner:string,clock:boolean){
    const old=await owned(id,owner);
    if(old.daily)throw new PriceChanged('每日规则本身不可直接提交');
    if(old.status!==(clock?'scheduled':'preview'))return old;
    if(old.dailyParent&&old.items.some(i=>i.state==='ready'&&!inRange(i.target,i.range)))throw new PriceChanged('当日售价不在授权范围内');
    if(!clock&&old.timedPreview)throw new PriceChanged('定时预览不能用于立即改价');
    if(clock){
      if(!old.scheduledAt||d.now()<old.scheduledAt)return old;
      if(d.now()>=old.scheduledAt+PRICE_CLOCK_GRACE){
        const reason='已错过执行窗口，未提交，请重新预览';
        const missed:PricePlan={...old,status:'stale',scheduleError:reason,finishedAt:d.now(),
          items:old.items.map(r=>r.state==='ready'?{...r,state:'skipped',reason}:r)};
        return await d.cas(missed,old)?missed:owned(id,owner);
      }
    }
    if(old.roundingRule!==SALE_PRICE_ROUNDING||old.items.some(r=>r.state==='ready'&&!integerSalePrice(r.target)))
      throw new PriceChanged('取整规则已更新，请重新预览并确认整数销售价；未执行改价');
    if(!clock&&d.now()>old.expiresAt)throw new PriceChanged('预览已过期，请重新预览确认');
    let plan:PricePlan={...old,status:'running',startedAt:d.now(),items:old.items.map(i=>({...i}))};
    if(!await d.cas(plan,old))return owned(id,owner);
    const shops=new Map<string,ShopContext>();
    try{
      // Validate EVERY store before the first write. The confirmed target is never replaced.
      for(const batch of batches(plan.items)){
        const shop=await d.context(batch[0].storeId);if(!shop)throw new PriceChanged('店铺已停用、移除或改价权限已变更，请重新预览');
        shops.set(shop.id,shop);
        for(const r of batch){
          if(shop.clientId!==r.clientId||shop.credentialTag!==r.credentialTag
            ||(shop.targets.get(r.offer)||'null')!==r.savedTarget||!sameCalculation(r.pick,shop.rows.find(p=>p.offer===r.offer))
            ||shop.fences.has(r.offer))throw new PriceChanged();
        }
        const live=await d.live(shop,batch.map(r=>r.offer),'confirm-check');
        const changed=batch.some(r=>{const v=live.get(r.offer);return !v||v.productId!==r.productId||v.sku!==r.sku||v.currency!==r.currency||v.promo!==r.current||v.base!==r.currentSale;});
        if(changed){await d.persistLive(shop,live);throw new PriceChanged();}
      }
      if(d.now()-(plan.startedAt||0)>4*60000)throw new PriceChanged('核对耗时过长，请重新预览');
      await d.claim(plan);
    }catch(e){
      const reason=e instanceof Error?e.message:'执行前核对失败';
      plan=clock?{...plan,status:'stale',scheduleError:reason,finishedAt:d.now(),items:plan.items.map(r=>r.state==='ready'?{...r,state:'skipped',reason}:r)}:{...plan,status:'stale'};await d.save(plan);await d.release(plan,plan.items);
      if(e instanceof PriceChanged)throw e;
      throw new PriceChanged('提交前核对未通过：'+(e as Error).message+'；未执行改价，请重新预览');
    }
    for(const batch of batches(plan.items)){
      // Stop before further writes if the plan aged or its source target changed.
      const latest=await d.context(batch[0].storeId);
      if((clock&&d.now()>=plan.scheduledAt!+PRICE_CLOCK_GRACE)||d.now()-(plan.startedAt||0)>4*60000||!latest||batch.some(r=>latest.credentialTag!==r.credentialTag||(latest.targets.get(r.offer)||'null')!==r.savedTarget||!sameCalculation(r.pick,latest.rows.find(p=>p.offer===r.offer)))){
        const pending=plan.items.filter(r=>r.state==='ready');
        plan.items=plan.items.map(r=>r.state==='ready'?{...r,state:'failed',reason:clock&&d.now()>=plan.scheduledAt!+PRICE_CLOCK_GRACE?'执行窗口已结束，未提交':'提交前价格或目标已变化，尚未发送；请重新预览确认'}:r);
        await d.save(plan);await d.release(plan,pending);break;
      }
      // Persist intent before sending. On a crash or timeout these items may only be read back, never resent.
      const keys=new Set(batch.map(r=>r.key));
      plan.items=plan.items.map(r=>keys.has(r.key)?{...r,submittedTarget:r.target!,state:'sending',reason:'正在提交，等待平台逐商品结果'}:r);
      await d.save(plan);
      let outcome:WriteResponse;
      const skipBlocked=async(blocked:Map<string,number>)=>{
        if(!blocked.size)return;
        const skipped=plan.items.filter(r=>blocked.has(r.key)).map(r=>{
          const retryAt=new Date(blocked.get(r.key)!).toISOString();
          return {...r,state:'skipped' as const,submittedTarget:undefined,accepted:false,retryAt,
            reason:'已达单商品每小时 10 次改价上限。北京时间 '+new Date(retryAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+' 后可重新预览'};
        });
        const byKey=new Map(skipped.map(r=>[r.key,r]));
        plan.items=plan.items.map(r=>byKey.get(r.key)??r);
        await d.save(plan);await d.release(plan,skipped);
      };
      try{outcome=await d.send(shops.get(batch[0].storeId)!,batch,{jobId:plan.id,skipBlocked});}
      catch{outcome={kind:'uncertain',reason:'网络连接中断，无法确认平台是否已接收；请刷新结果，不会自动重发'};}
      const sending=new Set(plan.items.filter(r=>r.state==='sending').map(r=>r.key));
      const dispatched=batch.filter(r=>sending.has(r.key));
      const results:PriceUpdateItem[]=outcome.kind==='result'?parsePriceResults(dispatched,outcome.data):dispatched.map(r=>({...r,state:outcome.kind==='not-sent'?'skipped':outcome.kind==='rejected'?'failed':'pending',reason:outcome.reason,submissionIssue:outcome.kind==='uncertain'?outcome.reason:undefined,accepted:false}));
      const byKey=new Map(results.map(r=>[r.key,r]));
      plan.items=plan.items.map(r=>byKey.has(r.key)?{...byKey.get(r.key)!,submittedTarget:outcome.kind==='not-sent'?undefined:r.submittedTarget}:r);
      await d.save(plan);
      await d.release(plan,results.filter(r=>r.state==='failed'||r.state==='skipped'));
    }
    plan.status='done';plan.finishedAt=d.now();await d.save(plan);
    return refresh(id,owner,undefined,{source:'post-submit'});
  }
  async function refresh(id:string,owner:string,onlyStoreId?:string,options:RefreshOptions={}):Promise<PricePlan>{
    let plan=await owned(id,owner);
    if(plan.status!=='done'&&plan.status!=='running')return plan;
    const stores=onlyStoreId?[onlyStoreId]:new Set(plan.items.map(row=>row.storeId));
    for(const storeId of stores){
      const releaseCheck=d.acquireCheck?await d.acquireCheck(plan,storeId,options.source??'manual-check'):undefined;
      if(releaseCheck===null){plan=await owned(id,owner);continue;}
      try{plan=await refreshStore(id,owner,storeId,{...options,renew:releaseCheck?.renew??options.renew},new Map());}
      finally{if(releaseCheck)await releaseCheck();}
    }
    return plan;
  }
  async function refreshStore(id:string,owner:string,onlyStoreId:string,options:RefreshOptions,reads:Map<string,Promise<Map<string,LivePrice>>>,attempt=0):Promise<PricePlan>{
    let plan=await owned(id,owner);
    if(plan.status==='running'){
      if(d.now()-(plan.startedAt||0)<6*60000)return plan;
      // A process interrupted before send cannot be mistaken for a failed external write.
      const recovered:PricePlan={...plan,status:'done',finishedAt:d.now(),items:plan.items.map(r=>r.state==='sending'
        ?{...r,state:'pending',reason:'请求中断，结果待核对；不会自动重发'}:r.state==='ready'?{...r,state:'failed',reason:'执行中断，该商品尚未发出请求'}:r)};
      if(!await d.cas(recovered,plan))return owned(id,owner);
      plan=recovered;await d.release(plan,plan.items.filter(r=>r.state==='failed'));
    }
    if(plan.status!=='done')return plan;
    const before=structuredClone(plan);
    plan.items=plan.items.map(r=>r.storeId===onlyStoreId&&(!options.offers||options.offers.has(r.offer))&&legacyThrottled(r)
      ?{...r,state:'pending',submissionIssue:r.reason,accepted:false}:r);
    for(const id of new Set(plan.items.filter(r=>['pending','expired'].includes(r.state)&&r.storeId===onlyStoreId).map(r=>r.storeId))){
      const current=d.currentOffers?await d.currentOffers(plan,id):new Set(plan.items.filter(r=>r.storeId===id).map(r=>r.offer));
      const rows=plan.items.filter(r=>r.storeId===id&&['pending','expired'].includes(r.state)&&current.has(r.offer)&&(!options.offers||options.offers.has(r.offer)));
      if(!rows.length)continue;
      const wanted=new Set(rows.map(r=>r.key));
      const refreshedAt=new Date(d.now()).toISOString();
      const expired=d.now()-(plan.startedAt??plan.createdAt)>=PRICE_CONFIRMATION_TIMEOUT;
      const unconfirmed=(r:PriceUpdateItem,reason:string,checkError='',checkedBase?:number|null):PriceUpdateItem=>({
        ...r,refreshedAt,checkError,...(checkedBase===undefined?{}:{checkedBase,checkedInteger:roundSalePrice(checkedBase)}),
        state:expired?'expired':'pending',
        ...(expired?{confirmationExpiredAt:refreshedAt}:{}),
        reason:expired?'超过30分钟仍未确认。'+reason+'；旧任务占用已解除，重新选择后须再次预览确认，不会自动重发':reason,
      });
      try{
        const shop=await d.context(id);
        if(!shop)throw new Error('店铺不存在、已停用或当前账号无法核对该店铺');
        if(rows.some(r=>r.clientId!==shop.clientId))throw new Error('店铺身份已变更，无法核对原提交记录');
        const offers=rows.map(r=>r.offer).sort(),readKey=JSON.stringify(offers);
        if(!reads.has(readKey))reads.set(readKey,d.live(shop,offers,options.source??'manual-check',options.renew));
        const live=await reads.get(readKey)!;
        await d.persistLive(shop,live);
        const stillCurrent=d.currentOffers?await d.currentOffers(plan,id):current;
        plan.items=plan.items.map(r=>{
          if(!wanted.has(r.key)||!stillCurrent.has(r.offer))return r;
          const v=live.get(r.offer);
          if(!v)return unconfirmed(r,'平台未返回该商品','平台未返回该商品');
          if(v.offer!==r.offer||v.productId!==r.productId||v.sku!==r.sku||v.currency!==r.currency)return unconfirmed(r,'商品身份或币种与提交记录不一致','商品身份或币种与提交记录不一致');
          const checkedInteger=roundSalePrice(v.base);
          if(checkedInteger===null)return unconfirmed(r,'平台未提供有效销售价','平台未提供有效销售价',v.base);
          const actualSubmitted=r.submittedTarget??r.target;
          const confirmationTarget=plan.roundingRule===SALE_PRICE_ROUNDING
            ?(integerSalePrice(actualSubmitted)?actualSubmitted:null):roundSalePrice(actualSubmitted);
          if(confirmationTarget===null)return unconfirmed(r,'原提交价格缺失或无效，无法核实','原提交价格缺失或无效，无法核实',v.base);
          const evidence={...r,checkedInteger,confirmationTarget};
          const legacy=plan.roundingRule!==SALE_PRICE_ROUNDING?'；旧版本实际提交 '+actualSubmitted+' '+r.currency+'，按现行规则取整核实，原提交记录保留':'';
          // import/prices writes price.price. Campaign marketing_seller_price may legitimately differ.
          if(checkedInteger===confirmationTarget)return {...evidence,state:'success',accepted:true,reason:'已核对：平台销售价 '+v.base+' '+r.currency+' 四舍五入为 '+checkedInteger+'，与提交核实值一致'+legacy,refreshedAt,checkedBase:v.base,checkError:''};
          return unconfirmed(evidence,(r.submissionIssue?r.submissionIssue+'。':r.accepted?'Ozon 已接收，':'提交结果未确认，')+'平台销售价 '+v.base+' '+r.currency+' 取整为 '+checkedInteger+'，尚未匹配提交值 '+confirmationTarget+' '+r.currency+legacy,'',v.base);
        });
      }catch(e){
        const message=e instanceof Error?e.message.slice(0,1000):'平台未提供具体原因';
        plan.items=plan.items.map(r=>wanted.has(r.key)?unconfirmed(r,'核对失败：'+message,message):r);
      }
    }
    await options.renew?.();
    if(await d.cas(plan,before)){await d.release(plan,plan.items.filter(r=>r.storeId===onlyStoreId&&(!options.offers||options.offers.has(r.offer))&&['success','expired','failed','skipped'].includes(r.state)));return plan;}
    if(attempt<2)return refreshStore(plan.id,owner,onlyStoreId,options,reads,attempt+1);
    return owned(plan.id,owner);
  }
  async function retry(id:string,owner:string){
    let plan=await owned(id,owner);
    if(plan.dailyParent)throw new Error('请重新选择商品并预览，不能重发每日任务');
    if(plan.status!=='done')throw new Error('请等待本次改价完成');
    if(plan.items.some(legacyThrottled))plan=await refresh(id,owner,undefined,{source:'manual-check'});
    const failed=plan.items.filter(r=>r.state==='failed'&&!legacyThrottled(r));if(!failed.length)throw new Error('没有可以重试的失败商品');
    const picks:PricePick[]=[];
    for(const r of failed){
      const shop=await d.context(r.storeId),row=shop?.rows.find(p=>p.offer===r.offer);
      // Retry is a NEW preview; stale targets require the user to select again, never silently change.
      if(!shop||!sameCalculation(r.pick,row)||(shop.targets.get(r.offer)||'null')!==r.savedTarget)throw new PriceChanged('失败商品的目标价或当前价格已变，请在列表重新选择并预览确认');
      picks.push(r.pick);
    }
    return preview(picks,owner);
  }
  async function cancel(id:string,owner:string){
    const old=await owned(id,owner);if(old.status!=='preview')return old;
    const next:PricePlan={...old,status:'cancelled',items:old.items.map(r=>r.state==='ready'?{...r,state:'skipped',reason:'用户已取消预览，未提交'}:r)};
    return await d.cas(next,old)?next:owned(id,owner);
  }
  return {preview,commit,refresh,retry,cancel,owned,schedule,cancelSchedule,runScheduled};
}
