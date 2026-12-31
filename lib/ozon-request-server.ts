import {env} from 'cloudflare:workers';
import type {Store} from './server';
import {sellerAttempt,markPriceObservation,priceObservationAt,type SellerScope,type GateResult,type SellerTransport,type RequestTotals} from './ozon-request';
export {OzonEndpointBusy,OzonRateLimitError} from './ozon-request';

const database=()=>(env as unknown as {DB:D1Database}).DB;
const empty:RequestTotals={requests:0,repeated:0,retries:0,limited:0,blocked:0,reused:0};
const gateKey=(s:SellerScope)=>'seller-gate:'+s.clientId+':'+s.endpoint;
interface GateState {token:string;lease:number;next:number;retryAt:number;streak:number;recent:Record<string,number>;lastProbe?:number}
export type SellerStats=SellerScope&RequestTotals&{day:string};

// The 14-slot date ring bounds storage even if a shop makes requests indefinitely.
async function count(scope:SellerScope,delta:Partial<RequestTotals>){
  const now=new Date(),day=now.toISOString().slice(0,10),slot=Math.floor(now.getTime()/86400000)%14;
  const key=['seller-calls',scope.clientId,slot,scope.endpoint,scope.source].join(':');
  const record:SellerStats={...scope,day,...empty,...delta};
  const additions=Object.keys(empty).map(name=>
    `'$.${name}',json_extract(monitor_state.value,'$.${name}')+json_extract(excluded.value,'$.${name}')`
  ).join(',');
  await database().prepare(`INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=CASE WHEN json_extract(monitor_state.value,'$.day')=json_extract(excluded.value,'$.day')
    THEN json_set(monitor_state.value,${additions}) ELSE excluded.value END, updated_at=excluded.updated_at`)
    .bind(key,JSON.stringify(record),now.toISOString()).run();
}
export function recordPriceReuse(clientId:string,endpoint:string,source:string){
  return count({clientId,endpoint,source},{reused:1});
}
export async function priceRequestStats(clientId:string,days=1):Promise<SellerStats[]>{
  const lower=new Date(Date.now()-(Math.min(14,Math.max(1,days))-1)*86400000).toISOString().slice(0,10);
  const prefix='seller-calls:'+clientId+':';
  const rows=await database().prepare("SELECT value FROM monitor_state WHERE key>=? AND key<? AND json_extract(value,'$.day')>=? ORDER BY key")
    .bind(prefix,prefix+'\uffff',lower).all<{value:string}>();
  return rows.results.map(r=>JSON.parse(r.value) as SellerStats);
}
// Serialize per shop, except for paired reads from one cloud day. On contention, tickets let
// confirmed writes and verification pass background scans between HTTP calls.
function priority(s:SellerScope){
  if(s.endpoint==='/v1/product/import/prices')return 0;
  if(/check|confirm|submit|preview|verify/.test(s.source))return 1;
  if(/manual|returns-view|store-test/.test(s.source))return 2;
  if(['/v1/analytics/stocks','/v5/product/info/prices'].includes(s.endpoint))return 3;
  return 4;
}
const tickets=new WeakMap<SellerScope,string>();
// Keep the per-attempt group out of persistent request statistics.
const groups=new WeakMap<SellerScope,string>();
async function take(scope:SellerScope,now:number):Promise<GateResult>{
  const key=gateKey(scope),token=crypto.randomUUID(),lease=now+35000;
  const gates='seller-gate:'+scope.clientId+':',queue='seller-queue:'+scope.clientId+':';
  const rank=priority(scope),ticket=tickets.get(scope),group=groups.get(scope)??null;
  // Protect burst-prone endpoints across tabs and stores. Share only
  // the short request spacing. Each client's Retry-After remains independent.
  const shared=scope.endpoint==='/v1/analytics/stocks'||scope.endpoint==='/v1/report/products/create'||scope.endpoint==='/v3/posting/fbo/list';
  const stagger=shared?`AND NOT EXISTS (
    SELECT 1 FROM monitor_state WHERE key>='seller-gate:' AND key<'seller-gate;'
    AND key GLOB 'seller-gate:*:'||?
    AND max(json_extract(value,'$.lease'),json_extract(value,'$.next'))>?
  )`:'';
  const state=await database().prepare(`INSERT INTO monitor_state(key,value,updated_at)
    SELECT ?,?,? WHERE NOT EXISTS (
      SELECT 1 FROM monitor_state WHERE key>=? AND key<? AND json_extract(value,'$.lease')>?
        AND COALESCE(json_extract(value,'$.group'),'') IS NOT ?
    ) AND NOT EXISTS (
      SELECT 1 FROM monitor_state WHERE key>=? AND key<? AND json_extract(value,'$.expires')>?
    ) ${stagger}
    ON CONFLICT(key) DO UPDATE SET value=json_set(monitor_state.value,'$.token',?,'$.lease',?,'$.group',?),updated_at=excluded.updated_at
    WHERE max(json_extract(monitor_state.value,'$.lease'),json_extract(monitor_state.value,'$.next'),json_extract(monitor_state.value,'$.retryAt'))<=?
    RETURNING value`).bind(key,JSON.stringify({token,lease,group,next:0,retryAt:0,streak:0,recent:{}}),new Date(now).toISOString(),
      gates,gates+'\uffff',now,group,queue,queue+rank,now,...(shared?[scope.endpoint,now]:[]),token,lease,group,now).first<{value:string}>();
  if(ticket&&state){
    await database().prepare('DELETE FROM monitor_state WHERE key=?').bind(ticket).run();
    tickets.delete(scope);
  }
  if(state){const {streak,recent,lastProbe}=JSON.parse(state.value) as GateState;return {permit:{token,streak,recent,lastProbe}};}
  const other=await database().prepare('SELECT value FROM monitor_state WHERE key=?').bind(key).first<{value:string}>();
  const gate=other?JSON.parse(other.value) as GateState:null;
  if(gate&&gate.retryAt>now){
    if(ticket){
      await database().prepare('DELETE FROM monitor_state WHERE key=?').bind(ticket).run();
      tickets.delete(scope);
    }
    return {blockedUntil:gate.retryAt,cooldown:true};
  }
  if(!ticket&&rank<4&&(!gate||gate.next<=now)){
    const name=queue+rank+':'+token;
    await database().prepare("DELETE FROM monitor_state WHERE key>=? AND key<? AND json_extract(value,'$.expires')<=?").bind(queue,queue+'\uffff',now).run();
    await database().prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)').bind(name,JSON.stringify({expires:now+24000}),new Date(now).toISOString()).run();
    tickets.set(scope,name);
  }
  return {blockedUntil:Math.max(now+(shared?1000:250),gate?.next??0),cooldown:false};
}
// These spacings are conservative local scheduling budgets. Platform-provided
// Retry-After takes precedence; do not assume all endpoints have the same quota.
const spacing:Record<string,number>={
  '/v1/finance/accrual/by-day':1000,
  '/v1/analytics/stocks':3500,'/v3/supply-order/get':1000,'/v3/posting/fbo/list':500,
  '/v1/report/products/create':5000,'/v1/report/info':2000,
  '/v3/product/info/list':250,'/v5/product/info/prices':250,'/v1/product/import/prices':1000,
};
const io:SellerTransport={
  now:Date.now,random:Math.random,sleep:ms=>new Promise(r=>setTimeout(r,ms)),take,count,
  async finish(scope,permit,done){
    const gap=spacing[scope.endpoint]??100;
    // After an actual 429 space out the next same-endpoint call, even if
    // another shop is next in the queue. Never share account cooldowns.
    const recentProbe=permit.lastProbe!==undefined&&done.at-permit.lastProbe<5*60000;
    const spacingMs=done.streak?Math.min(12000,gap*3):recentProbe?gap*2:gap;
    const value:GateState={token:'',lease:0,next:done.at+spacingMs,retryAt:done.retryAt,streak:done.streak,recent:permit.recent,lastProbe:permit.lastProbe};
    if(done.streak&&!scope.endpoint.startsWith('performance:'))
      console.warn('seller-429',scope.endpoint,scope.source,'streak',done.streak,'delay-ms',Math.max(0,done.retryAt-done.at));
    await database().prepare("UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND json_extract(value,'$.token')=?")
      .bind(JSON.stringify(value),new Date(done.at).toISOString(),gateKey(scope),permit.token).run();
  },
};
async function readFingerprint(text:string){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest).subarray(0,12),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function performanceCall(scope:SellerScope,mode:'read'|'once',queryIdentity:string,send:()=>Promise<Response>){
  return sellerAttempt(io,scope,mode,mode==='read'?await readFingerprint(queryIdentity):'',send);
}
// The report file is served by Ozon's CDN. Keep seller credentials and the
// signed URL out of both the GET headers and the persistent counters.
export async function sellerReportFile(store:Store,url:URL,source:string){
  if(!store.api_key)store=await (await import('./shop-vault')).sellerStore(store);
  const scope={clientId:store.client_id,endpoint:'report-download',source};
  return sellerAttempt(io,scope,'read',await readFingerprint(url.href),()=>
    fetch(url,{redirect:'manual',signal:AbortSignal.timeout(25000)}));
}
async function request(store:Store,path:string,body:unknown,source:string,mode:'read'|'once'){
  if(!store.api_key)store=await (await import('./shop-vault')).sellerStore(store);
  let json=typeof body==='function'?'':JSON.stringify(body);
  const scope={clientId:store.client_id,endpoint:path,source};
  if(source==='cloud-report'&&mode==='read'&&store.cloudGroup)groups.set(scope,store.cloudGroup);
  const fingerprint=mode==='read'?await readFingerprint(json):'';
  // One bounded last-result slot per shop. Only product identifiers are
  // reusable; never a sale price, a write, or the final pre-submit check.
  const identity=path==='/v3/product/info/list'&&source!=='confirm-check';
  const cacheKey='seller-identity:'+store.client_id;
  const tag=identity?await readFingerprint(store.api_key+'|'+json):'';
  async function prepare(repeated:boolean){
    if(typeof body==='function')json=JSON.stringify(await body());
    if(!identity||!repeated)return;
    const row=await database().prepare('SELECT value FROM monitor_state WHERE key=?').bind(cacheKey).first<{value:string}>();
    const hit=row&&JSON.parse(row.value);
    if(hit?.tag===tag&&Date.now()-hit.at<15000)return Response.json({items:hit.items});
  }
  return sellerAttempt(io,scope,mode,fingerprint,async()=>{
    try{
      const response=await fetch('https://api-seller.ozon.ru'+path,{
        method:'POST',headers:{'Client-Id':store.client_id,'Api-Key':store.api_key,'Content-Type':'application/json'},
        body:json,redirect:'manual',signal:AbortSignal.timeout(20000),
      });
      if(path==='/v5/product/info/prices')markPriceObservation(response,Date.now());
      if(identity&&response.ok){
        const data=await response.json() as import('./seller-types').SellerPage;
        if(Array.isArray(data.items)&&data.items.length){
          const items=data.items.map((p)=>({id:p.id,sku:p.sku,offer_id:p.offer_id,name:p.name,
            sources:p.sources?.map((s)=>({sku:s.sku}))}));
          await database().prepare('INSERT OR REPLACE INTO monitor_state(key,value,updated_at) VALUES(?,?,?)')
            .bind(cacheKey,JSON.stringify({tag,at:Date.now(),items}),new Date().toISOString()).run().catch(()=>{});
        }
        return Response.json(data);
      }
      return response;
    }catch{throw new Error(path+'：网络连接失败或超时，未获得 Ozon 响应');}
  },prepare);
}
export function sellerWrite(store:Store,path:string,body:unknown,source:string){
  return request(store,path,body,source,'once');
}
export async function sellerJson<T=import('./seller-types').SellerPage>(store:Store,path:string,body:unknown,source:string){
  const once=path==='/v1/product/import/prices'||path.endsWith('/create');
  const response=await request(store,path,body,source,once?'once':'read');
  if(!response.ok){
    const status=response.status;
    const reason=status===401?'密钥或 Client ID 无效':status===403?'接口权限不足或访问被拒绝':status===404?'接口不存在':status===400?'请求参数不被当前接口接受':'Ozon 服务异常';
    await response.body?.cancel();
    throw new Error(path+'：HTTP '+status+' · '+reason);
  }
  const data=await response.json() as T;
  if(path==='/v5/product/info/prices'&&data&&typeof data==='object')markPriceObservation(data,priceObservationAt(response));
  return data;
}
