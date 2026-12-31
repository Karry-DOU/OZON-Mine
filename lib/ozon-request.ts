/** Retry policy for the Seller API. The durable store serializes one in-flight
 * HTTP attempt per client/endpoint across Worker isolates. */
export type SellerScope={clientId:string;endpoint:string;source:string};
const observationTimes=new WeakMap<object,number>();
export function markPriceObservation(value:object,at:number){observationTimes.set(value,at);}
export function priceObservationAt(value:object){return observationTimes.get(value)??Date.now();}
export type RequestTotals={requests:number;repeated:number;retries:number;limited:number;blocked:number;reused:number};
export type AttemptPermit={token:string;streak:number;recent:Record<string,number>;lastProbe?:number};
export type GateResult={permit:AttemptPermit}|{blockedUntil:number;cooldown:boolean};
export type SellerTransport={
  now:()=>number;random:()=>number;sleep:(ms:number)=>Promise<void>;
  take:(scope:SellerScope,now:number)=>Promise<GateResult>;
  finish:(scope:SellerScope,permit:AttemptPermit,done:{at:number;retryAt:number;streak:number})=>Promise<void>;
  count:(scope:SellerScope,counts:Partial<RequestTotals>)=>Promise<void>;
};
export class OzonRateLimitError extends Error{
  readonly status=429;
  readonly endpoint:string;
  readonly retryAt:number;
  readonly sent:boolean;
  constructor(endpoint:string,retryAt:number,sent:boolean){
    super('已限流，稍后重试 · '+endpoint);
    this.name='OzonRateLimitError';this.endpoint=endpoint;this.retryAt=retryAt;this.sent=sent;
  }
}
export class OzonUnavailable extends Error{
  readonly retryAt:number;
  constructor(endpoint:string,status:number,retryAt:number){
    super(endpoint+'：HTTP '+status+' · 服务暂不可用');
    this.retryAt=retryAt;
  }
}
export class OzonEndpointBusy extends Error {
  readonly sent=false;
  constructor(){super('同一接口正在处理其他请求，请稍后重试');}
}
export function retryAfterAt(header:string|null,now:number,streak:number,jitter:number):number{
  const value=header?.trim();
  if(value){
    const seconds=/^\d+(?:\.\d+)?$/.test(value)?Number(value):null;
    const absolute=seconds!==null?now+seconds*1000:(/^[a-z]{3},?\s|^[a-z]+,\s/i.test(value)?Date.parse(value):NaN);
    if(Number.isFinite(absolute)&&absolute<=8640000000000000)return Math.max(now+1000,Math.ceil(absolute));
  }
  const minutes=[5,15,30,60,120][Math.max(0,Math.min(streak,4))];
  return now+Math.min(7200000,minutes*60000+Math.round(jitter*5000));
}
// Only these idempotent page reads can be resumed in the current task.
// Do not include report creation, price submissions or pre-submit checks.
const recoverable=new Set(['/v1/analytics/stocks','/v3/posting/fbo/list','/v1/report/info','report-download','/v5/product/info/prices']);
const syncSources=new Set(['manual','poll','scheduled','idle-manual','idle-poll','workbench']);
export async function sellerAttempt(
  io:SellerTransport,scope:SellerScope,mode:'read'|'once',fingerprint:string,
  send:()=>Promise<Response>,prepare?:(repeated:boolean)=>Promise<void|Response>,
):Promise<Response>{
  const start=io.now();
  let recovering=false;
  for(let attempt=0;;attempt++){
    let gate=await io.take(scope,io.now());
    while(!('permit' in gate)){
      if(gate.cooldown){
        await io.count(scope,{blocked:1});
        throw new OzonRateLimitError(scope.endpoint,gate.blockedUntil,false);
      }
      if(io.now()-start>24000)throw new OzonEndpointBusy();
      const pause=Math.max(150,Math.min(1200,gate.blockedUntil-io.now()));
      await io.sleep(pause+Math.floor(io.random()*100));
      gate=await io.take(scope,io.now());
    }
    const {permit}=gate,now=io.now();
    // Keep a bounded window of identical read payloads. Retries are also counted
    // separately, so a repeated observation does not imply an unwanted write.
    permit.recent=Object.fromEntries(Object.entries(permit.recent).filter(([,at])=>at>now-15000));
    const repeated=fingerprint&&permit.recent[fingerprint]!==undefined?1:0;

    let retryAt=0,streak=0,again=false;
    try{
      // Resolve item quotas after obtaining the durable endpoint permit, before counting an HTTP request.
      const cached=await prepare?.(!!repeated);
      if(cached){
        await io.count(scope,{reused:1});
        return cached;
      }
      if(fingerprint)permit.recent[fingerprint]=now;
      await io.count(scope,{requests:1,repeated,retries:attempt?1:0});
      const response=await send();
      if(response.status===429){
        streak=permit.streak+1;
        const header=response.headers.get('Retry-After');
        const at=io.now(),jitter=io.random();
        retryAt=retryAfterAt(header,at,permit.streak,jitter);
        await response.body?.cancel();
        await io.count(scope,{limited:1});
        // One recovery per shop/endpoint across pages and Workers, not one
        // extra attempt for every page of a large sale or stock scan.
        const retryRead=attempt===0&&permit.streak===0&&mode==='read'&&
          (permit.lastProbe===undefined||at-permit.lastProbe>=30*60000)&&
          recoverable.has(scope.endpoint)&&syncSources.has(scope.source);
        if(retryRead){
          // Publish the wait to all Workers before sleeping. A missing header
          // gets one conservative probe, then the normal long backoff.
          const resume=header?.trim()?Math.max(at+5000,retryAt):at+12000+Math.round(jitter*2000);
          if(resume-start<=16000){
            permit.lastProbe=at;retryAt=resume;recovering=true;again=true;
          }
        }
        if(!again)throw new OzonRateLimitError(scope.endpoint,retryAt,true);
      }else if(response.status>=500&&mode==='read'&&scope.source==='cloud-report'){
        // Let the persisted slice budget own retries instead of sleeping inside a Worker.
        const header=response.headers.get('Retry-After');
        if(header&&[500,502,503,504].includes(response.status)){
          const until=retryAfterAt(header,io.now(),0,io.random());
          await response.body?.cancel();
          throw new OzonUnavailable(scope.endpoint,response.status,until);
        }
        return response;
      }else if(response.status>=500&&mode==='read'&&attempt<2&&!recovering){
        const header=response.headers.get('Retry-After');
        retryAt=header?retryAfterAt(header,io.now(),attempt,io.random()):io.now()+Math.round(5000*2**attempt*(1+io.random()/4));
        if(retryAt-start>8000)return response;
        await response.body?.cancel();
        again=true;
      }else return response;
    }finally{
      await io.finish(scope,permit,{at:io.now(),retryAt:streak?retryAt:0,streak});
    }
    if(again)await io.sleep(Math.max(0,retryAt-io.now()));
  }
}
