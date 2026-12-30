import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../app/chatgpt-auth';
import { defaults, Settings } from './model';
import {OzonRateLimitError} from './ozon-request';
import type {PriceRow} from './pricing';
export type Store = { sellerConfigured?:boolean; performanceConfigured?:boolean; id: string; name: string; client_id: string; api_key: string; enabled: boolean; timezone?:string; requestSource?:string };
const runtime = () => env as unknown as { DB: D1Database; };
export async function authorize(request: Request) {
  const user = await getChatGPTUser();
  if (!user) throw new Error('UNAUTHORIZED');
  if(!canReadLedger(user.email)&&request.method!=='GET'&&new URL(request.url).pathname!=='/api/page-visits') throw new Error('FORBIDDEN');
  const origin = request.headers.get('origin');
  if (request.method !== 'GET' && origin && origin !== new URL(request.url).origin) throw new Error('FORBIDDEN');
  return user;
}
export async function readState<T>(key: string): Promise<T | null> {
  const row = await runtime().DB.prepare('SELECT value FROM monitor_state WHERE key = ?').bind(key).first<{ value: string }>();
  return row ? JSON.parse(row.value) : null;
}
export class StateConflictError extends Error {
  constructor(readonly latest:unknown,readonly updatedAt:string|null){
    super('数据已被他人或后台更新，请核对最新版本后重新保存');
  }
}
export async function versionedState<T>(key:string){
  const row=await runtime().DB.prepare('SELECT value,updated_at FROM monitor_state WHERE key=?').bind(key).first<{value:string;updated_at:string}>();
  return {value:row?JSON.parse(row.value) as T:null,updatedAt:row?.updated_at??null};
}
export async function versionedRange<T>(prefix:string){
  const rows=await runtime().DB.prepare('SELECT key,value,updated_at FROM monitor_state WHERE key>=? AND key<? ORDER BY key')
    .bind(prefix,prefix+'\uffff').all<{key:string;value:string;updated_at:string}>();
  return rows.results.map(r=>({key:r.key,value:JSON.parse(r.value) as T,updatedAt:r.updated_at}));
}
function nextVersion(previous:string|null){
  return new Date(Math.max(Date.now(),(Date.parse(previous??'')||0)+1)).toISOString();
}
export async function writeStateIfUnchanged(key:string,value:unknown,expected:unknown){
  if(expected!==null&&typeof expected!=='string')throw Error('缺少版本，请刷新后重试');
  const updatedAt=nextVersion(expected),db=runtime().DB;
  const result=expected===null
    ? await db.prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO NOTHING').bind(key,JSON.stringify(value),updatedAt).run()
    : await db.prepare('UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND updated_at=?').bind(JSON.stringify(value),updatedAt,key,expected).run();
  if(!result.meta.changes){
    const latest=await versionedState(key);
    throw new StateConflictError(latest.value,latest.updatedAt);
  }
  return updatedAt;
}
export async function writeState(key: string, value: unknown) {
  await runtime().DB.prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').bind(key, JSON.stringify(value), new Date().toISOString()).run();
}
export async function removeState(key: string) { await runtime().DB.prepare('DELETE FROM monitor_state WHERE key=?').bind(key).run(); }
export async function pageStates<T>(prefix:string,before:string,limit:number){
  const rows=await runtime().DB.prepare('SELECT value FROM monitor_state WHERE key>=? AND key<? ORDER BY key DESC LIMIT ?')
    .bind(prefix,prefix+(before||'\uffff'),limit).all<{value:string}>();
  return rows.results.map(r=>JSON.parse(r.value) as T);
}
// Copy already final orders inside SQLite, without fetching historical
// bundles again or passing their item arrays through the worker's job state.
export async function copyClosedSupplies(from:string,to:string,ids:string[]){
  const rows=await runtime().DB.prepare(`INSERT OR REPLACE INTO monitor_state(key,value,updated_at)
    SELECT ?||i.value,m.value,m.updated_at FROM json_each(?) i
    JOIN monitor_state m ON m.key=?||i.value
    WHERE m.value->>'$.state' IN ('COMPLETED','CANCELLED','OVERDUE')
    RETURNING value->>'$.id' AS id`).bind(to,JSON.stringify(ids),from).all<{id:string}>();
  return new Set(rows.results.map(r=>String(r.id)));
}
export async function countStates(prefix:string){
  const row=await runtime().DB.prepare('SELECT count(*) AS n FROM monitor_state WHERE key>=? AND key<?').bind(prefix,prefix+'\uffff').first<{n:number}>();
  return row?.n??0;
}
// Resolve the published generation and its orders in the same database snapshot.
export async function publishedSupplies<T>(clientId:string):Promise<T[]>{
  const rows=await runtime().DB.prepare(`WITH live AS (
    SELECT ? || json_extract(value,'$.run') || ':' AS prefix FROM monitor_state WHERE key=?
  ) SELECT o.value FROM live JOIN monitor_state o ON o.key>=live.prefix AND o.key<live.prefix||'\uffff'`)
    .bind('fbo-orders:'+clientId+':','fbo-live:'+clientId).all<{value:string}>();
  return rows.results.map(r=>JSON.parse(r.value));
}
export async function putStateBatch(entries:{key:string;value:unknown}[]){
  const at=new Date().toISOString(),db=runtime().DB;
  await db.batch(entries.map(e=>db.prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(e.key,JSON.stringify(e.value),at)));
}

// "base" supplies the roster, website price, fees and last full success. The
// other snapshot can override only sale/promotion fields that were actually
// observed later. SQLite runs the join and the write under one transaction.
const currentPriceRows=`
  , defaults AS MATERIALIZED (
    SELECT coalesce(base->>'$.priceScanStartedAt',base->>'$.at','') AS base_since,
      coalesce(other->>'$.priceScanStartedAt',other->>'$.at','') AS other_since FROM input
  ), base_rows AS MATERIALIZED (
    SELECT j.key AS pos,j.value AS row,j.value->>'$.offer' AS offer,
      coalesce(j.value->>'$.priceCheckedAt',(SELECT base_since FROM defaults)) AS observed
    FROM input b,json_each(b.base,'$.rows') j
  ), updates AS MATERIALIZED (
    SELECT j.key AS pos,j.value AS row,j.value->>'$.offer' AS offer,
      coalesce(j.value->>'$.priceCheckedAt',(SELECT other_since FROM defaults)) AS observed
    FROM input b,json_each(b.other,'$.rows') j
  ), merged AS (
    SELECT 0 AS appended,b.pos,CASE WHEN u.observed>b.observed THEN
      json_set(b.row,'$.base',u.row->>'$.base','$.promo',u.row->>'$.promo',
        '$.promoCurrency',u.row->>'$.promoCurrency','$.priceCheckedAt',u.observed)
      ELSE b.row END AS row
    FROM base_rows b LEFT JOIN updates u ON u.offer=b.offer
    UNION ALL
    SELECT 1,u.pos,u.row FROM updates u LEFT JOIN base_rows b ON b.offer=u.offer
    WHERE b.offer IS NULL AND u.observed>(SELECT base_since FROM defaults)
  ), document AS (
    SELECT json_set(base,'$.rows',(SELECT json_group_array(json(row)) FROM
      (SELECT row FROM merged ORDER BY appended,pos))) AS value FROM input
  )`;

export async function persistPriceObservations(client:string,rows:PriceRow[]){
  if(!rows.length)return;
  const key='price-snapshot:'+client;
  await runtime().DB.prepare(`WITH input AS MATERIALIZED (
    SELECT value AS base,? AS other FROM monitor_state WHERE key=?
  ) ${currentPriceRows} UPDATE monitor_state SET value=(SELECT value FROM document),updated_at=? WHERE key=?`)
    .bind(JSON.stringify({rows}),key,new Date().toISOString(),key).run();
}

export async function finishPriceSync(client:string,snapshot:{at:string;priceScanStartedAt:string;rows:PriceRow[];reportStartedAt?:string;promoAt?:string;siteAt?:string|null}){
  const db=runtime().DB,prefix='discount:'+client+':',key='price-snapshot:'+client;
  const stagePrefix='price-stage:'+client+':';
  // Archive both the old snapshot (also covers pre-history installations) and this sync in the same transaction.
  const archive=db.prepare(`INSERT OR IGNORE INTO monitor_state(key,value,updated_at)
    SELECT ?||hex(j.value->>'$.offer')||':'||(s.value->>'$.at'),
      json_object('at',s.value->>'$.at','site',j.value->>'$.site','promo',j.value->>'$.promo','currency',j.value->>'$.promoCurrency'),s.value->>'$.at'
    FROM monitor_state s,json_each(s.value,'$.rows') j WHERE s.key=? AND (j.value->>'$.site')>0 AND (j.value->>'$.promo')>0
    AND (j.value->>'$.siteCurrency')=(j.value->>'$.promoCurrency') AND (j.value->>'$.promoCurrency')<>''`);
  const publish=db.prepare(`WITH input AS MATERIALIZED (
    SELECT ? AS base,(SELECT value FROM monitor_state WHERE key=?) AS other
  ) ${currentPriceRows} INSERT OR REPLACE INTO monitor_state(key,value,updated_at) SELECT ?,value,? FROM document`);
  await db.batch([archive.bind(prefix,key),publish.bind(JSON.stringify(snapshot),key,key,snapshot.at),
    archive.bind(prefix,key),db.prepare('DELETE FROM monitor_state WHERE key IN (?,?,?) OR (key>=? AND key<?)').bind('price-job:'+client,'price-sync-error:'+client,'promo-sync-error:'+client,stagePrefix,stagePrefix+'\uffff')]);
}
export async function discountRecords(client:string,offer:string,from:string,before:string){
  const db=runtime().DB,prefix='discount:'+client+':';
  const result=await db.prepare(`SELECT value FROM monitor_state
    WHERE key >= (?||hex(?)||':'||?) AND key < (?||hex(?)||':'||?) ORDER BY key DESC LIMIT 52`)
    .bind(prefix,offer,from,prefix,offer,before).all<{value:string}>();
  return result.results.map(r=>JSON.parse(r.value) as import('./sheet-profit').Observation);
}
// Merge only submitted fields so partial imports and edits of unrelated fees compose.
// All three statements see the same guard inside one D1 transaction.
// A stale key suppresses BOTH the archive and the write for the entire set.
export async function mergeVersionedFees(entries:{key:string;value:{offer:string}}[],versions:unknown,replace=false){
  if(!versions||typeof versions!=='object')throw Error('缺少成本版本，请刷新后重试');
  const edits=entries.map(({key,value})=>{
    const expected=(versions as Record<string,unknown>)[key];
    if(expected!==null&&typeof expected!=='string')throw Error('缺少成本版本，请刷新后重试');
    return {key,value,expected,at:nextVersion(expected)};
  });
  const input=JSON.stringify(edits),db=runtime().DB;
  const guard=`WITH edits AS MATERIALIZED (
    SELECT value->>'$.key' AS k,value->>'$.expected' AS expected,value->>'$.at' AS at,value->'$.value' AS patch FROM json_each(?)
  ), conflicts AS MATERIALIZED (
    SELECT e.k,m.value,m.updated_at FROM edits e LEFT JOIN monitor_state m ON m.key=e.k
    WHERE m.updated_at IS NOT e.expected OR (m.key IS NOT NULL AND e.expected IS NULL)
  ) `;
  const merge=replace?`CASE WHEN json_type(e.patch,'$.inputs.packing') IS NULL AND json_type(m.value,'$.inputs.packing') IS NOT NULL
    THEN json_set(e.patch,'$.inputs.packing',json_extract(m.value,'$.inputs.packing')) ELSE e.patch END`
    :`json_patch(CASE WHEN m.value IS NOT NULL AND json_extract(m.value,'$.currency') IS json_extract(e.patch,'$.currency')
      THEN m.value ELSE '{}' END,e.patch)`;
  const [result]=await db.batch<{k:string;value:string|null;updated_at:string|null}>([
    db.prepare(guard+'SELECT * FROM conflicts').bind(input),
    db.prepare(guard+`INSERT INTO monitor_state(key,value,updated_at)
      SELECT 'cost-archive:'||m.key||':'||e.at||':'||hex(randomblob(8)),
        json_object('at',m.updated_at,'record',json(m.value)),e.at
      FROM edits e JOIN monitor_state m ON m.key=e.k WHERE NOT EXISTS(SELECT 1 FROM conflicts)`).bind(input),
    db.prepare(guard+`INSERT INTO monitor_state(key,value,updated_at)
      SELECT e.k,${merge},e.at FROM edits e LEFT JOIN monitor_state m ON m.key=e.k
      WHERE NOT EXISTS(SELECT 1 FROM conflicts)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).bind(input)
  ]);
  if(result.results.length){
    const offers=new Map(entries.map(e=>[e.key,e.value.offer]));
    throw new StateConflictError(result.results.map(r=>({offer:offers.get(r.k),value:r.value?JSON.parse(r.value):null,updatedAt:r.updated_at})),result.results[0].updated_at);
  }
}
export async function mergeFeeStates(entries:{key:string;value:{currency:string}|{offer:string;inputs:object}}[],replaceModels=false) {
  if(!entries.length)return;
  // Archive the previous saved value with its original timestamp in the same transaction.
  const archive=`INSERT INTO monitor_state(key,value,updated_at)
    SELECT 'cost-archive:'||key||':'||?||':'||hex(randomblob(8)),
      json_object('at',updated_at,'record',json(value)),?
    FROM monitor_state WHERE key=?`;
  // Original spreadsheets have no packing column. Keep that local input on re-import.
  const replace=`INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=CASE
      WHEN json_type(excluded.value,'$.inputs.packing') IS NULL AND json_type(monitor_state.value,'$.inputs.packing') IS NOT NULL
      THEN json_set(excluded.value,'$.inputs.packing',json_extract(monitor_state.value,'$.inputs.packing'))
      ELSE excluded.value END, updated_at=excluded.updated_at`;
  const sql=`INSERT INTO monitor_state(key,value,updated_at) VALUES(?,json_patch('{}',?),?)
    ON CONFLICT(key) DO UPDATE SET value=json_patch(
      CASE WHEN json_extract(monitor_state.value,'$.currency') IS json_extract(excluded.value,'$.currency')
      THEN monitor_state.value ELSE '{}' END, ?), updated_at=excluded.updated_at`;
  const db=runtime().DB, at=new Date().toISOString();
  await db.batch(entries.flatMap(({key,value})=>{
    const patch=JSON.stringify(value);
    return [db.prepare(archive).bind(at,at,key),replaceModels?db.prepare(replace).bind(key,patch,at):db.prepare(sql).bind(key,patch,at,patch)];
  }));
}
// D1 executes the batch transactionally: any failed insert rolls back the whole import.
export async function insertStates(entries:{key:string;value:unknown}[]) {
  if(!entries.length)return;
  await runtime().DB.batch(entries.map(e=>runtime().DB.prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)').bind(e.key,JSON.stringify(e.value),new Date().toISOString())));
}
export async function withOperationsLock<T>(fn:()=>Promise<T>):Promise<T> {
  if(!await acquire('operations'))throw new Error('其他补货操作正在保存，请稍后重试');
  try{return await fn();}finally{await removeState('lock:operations');}
}
export async function clearStoreCache(id:string) {
  await runtime().DB.prepare("DELETE FROM monitor_state WHERE key IN (?,?,?) OR key LIKE ?").bind('inventory:'+id,'catalog:'+id,'health:'+id,'sales:'+id+':%').run();
}
export async function getStores(): Promise<Store[]> {
  return (await import('./shop-vault')).workspaceShops((await ledger()).meta);
}
export const safeStore = (s: Store) => ({id:s.id,name:s.name,client_id:s.client_id,enabled:s.enabled,timezone:s.timezone||"Europe/Moscow",keyConfigured:!!s.sellerConfigured});
export async function settingsSnapshot(){
  const {value,updatedAt}=await versionedState<Settings>('settings');
  return {settings:{...defaults,...value,refresh:1800},settingsUpdatedAt:updatedAt};
}
export async function getSettings(): Promise<Settings> {return (await settingsSnapshot()).settings}
export async function stateRange<T>(prefix:string, from='', to='\uffff'):Promise<T[]> {
  const result=await runtime().DB.prepare('SELECT value FROM monitor_state WHERE key >= ? AND key < ? ORDER BY key').bind(prefix+from,prefix+to).all<{value:string}>();
  return result.results.map(r=>JSON.parse(r.value));
}
export async function pruneState(prefix:string, before:string) {
  await runtime().DB.prepare('DELETE FROM monitor_state WHERE key >= ? AND key < ?').bind(prefix,prefix+before).run();
}
export async function compareState(key:string, value:unknown, previous:unknown) {
  const result=previous===null
    ? await runtime().DB.prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO NOTHING').bind(key,JSON.stringify(value),new Date().toISOString()).run()
    : await runtime().DB.prepare('UPDATE monitor_state SET value=?, updated_at=? WHERE key=? AND value=?').bind(JSON.stringify(value),new Date().toISOString(),key,JSON.stringify(previous)).run();
  return result.meta.changes===1;
}
export function reply(data: unknown, status = 200) { return Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}); }
export function failure(e: unknown) {
  const message = e instanceof Error ? e.message : '操作失败';
  if(e instanceof StateConflictError)return reply({error:e.message,code:'STATE_CONFLICT',latest:e.latest,updatedAt:e.updatedAt},409);
  if(e instanceof OzonRateLimitError){
    const response=reply({error:message,rateLimited:true,retryAt:new Date(e.retryAt).toISOString()},429);
    response.headers.set('Retry-After',String(Math.max(1,Math.ceil((e.retryAt-Date.now())/1000))));
    return response;
  }
  return reply({error:message},message==='UNAUTHORIZED'?401:message==='FORBIDDEN'?403:400);
}
export async function acquire(key:string,leaseMs=180000) {
  const now = Date.now();
  const r = await runtime().DB.prepare('INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE CAST(monitor_state.value AS INTEGER) < ?').bind('lock:'+key,String(now+leaseMs),new Date().toISOString(),now).run();
  return (r.meta.changes || 0) > 0;
}

/** Reuse the existing numeric lock format during rolling deploys. Only the holder
 * of the exact lease it acquired can extend or release it. */
export function priceReportLease(client:string){return reportLease('prices:'+client);}
export async function reportLease(scope:string){
  const key='lock:'+scope,db=runtime().DB,now=Date.now(),duration=10*60000;
  let until=now+duration;
  const result=await db.prepare(`INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
    WHERE CAST(monitor_state.value AS INTEGER) < ?`)
    .bind(key,String(until),new Date(now).toISOString(),now).run();
  if(!result.meta.changes)return null;
  return {
    async renew(){
      const at=Date.now();
      if(until-at>duration/2)return;
      const next=at+duration;
      const changed=await db.prepare('UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND value=? AND CAST(value AS INTEGER)>=?')
        .bind(String(next),new Date(at).toISOString(),key,String(until),at).run();
      if(!changed.meta.changes)throw new Error('同步任务已交由其他页面接续');
      until=next;
    },
    release:()=>db.prepare('DELETE FROM monitor_state WHERE key=? AND value=?').bind(key,String(until)).run(),
  };
}


import {canReadLedger,ledger} from './sites-reports';
