export const priceWriteHour=60*60*1000;
export const hourlyProductLimit=10;
export const budgetKey=(client:string,productId:string)=>'price-write-budget:'+JSON.stringify([client,productId]);

/** Ozon counts calls per product, including calls whose outcome is unknown. */
export function allocatePriceWrites<T extends {key:string;productId:string}>(
  items:T[],history:Map<string,number[]>,now:number,
){
  const allowed:T[]=[],blocked=new Map<string,number>(),next=new Map<string,number[]>();
  for(const item of items){
    const times=(next.get(item.productId)??history.get(item.productId)??[])
      .filter(at=>Number.isFinite(at)&&at>now-priceWriteHour).sort((a,b)=>a-b);
    if(times.length>=hourlyProductLimit){
      blocked.set(item.key,times[times.length-hourlyProductLimit]+priceWriteHour);
      continue;
    }
    allowed.push(item);
    next.set(item.productId,[...times,now]);
  }
  return {allowed,blocked,next};
}

/** The endpoint's durable permit serializes this admission check across Workers.
 * Recover the preceding hour of v38 submissions when a product has no ledger yet. */
export async function readPriceBudget(db:D1Database,client:string,productIds:string[],jobId:string,now:number){
  const keys=productIds.map(id=>budgetKey(client,id));
  const saved=await db.prepare('SELECT key,value FROM monitor_state WHERE key IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(keys)).all<{key:string;value:string}>();
  const byKey=new Map(saved.results.map(row=>[row.key,row.value]));
  const history=new Map<string,number[]>(),missing:string[]=[];
  for(const id of productIds){
    const entry=byKey.get(budgetKey(client,id));
    if(entry!==undefined)history.set(id,JSON.parse(entry) as number[]);
    else missing.push(id);
  }
  if(missing.length){
    const cutoff=now-priceWriteHour;
    const old=await db.prepare(`WITH plans AS (
      SELECT value,coalesce(value->>'$.finishedAt',value->>'$.startedAt') AS at FROM monitor_state
      WHERE key>='price-update:' AND key<'price-update;' AND key<>? AND updated_at>=?
    )
    SELECT i.value->>'$.productId' AS productId,p.at FROM plans p, json_each(p.value,'$.items') i
    WHERE p.at>? AND i.value->>'$.clientId'=? AND i.value->>'$.productId' IN (SELECT value FROM json_each(?))
    AND i.value->>'$.submittedTarget' IS NOT NULL AND i.value->>'$.state' IN ('pending','sending','expired','success','failed')`)
      .bind('price-update:'+jobId,new Date(cutoff).toISOString(),cutoff,client,JSON.stringify(missing)).all<{productId:string;at:number}>();
    for(const row of old.results){
      const times=history.get(row.productId)??[];times.push(row.at);history.set(row.productId,times);
    }
  }
  return {history,byKey};
}

export async function savePriceBudget(db:D1Database,client:string,next:Map<string,number[]>,byKey:Map<string,string>,now:number){
  const rows=[...next].map(([id,times])=>{
    const key=budgetKey(client,id);
    return {key,times,previous:byKey.get(key)??null};
  });
  // This atomic compare also protects against a very slow Worker outliving its endpoint permit.
  const result=await db.prepare(`WITH incoming AS (
    SELECT value->>'$.key' AS k,value->'$.times' AS times,value->>'$.previous' AS previous FROM json_each(?)
  ), changed AS (
    SELECT 1 FROM incoming LEFT JOIN monitor_state s ON s.key=incoming.k WHERE s.value IS NOT incoming.previous LIMIT 1
  ) INSERT INTO monitor_state(key,value,updated_at) SELECT k,times,? FROM incoming WHERE NOT EXISTS(SELECT 1 FROM changed)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
    .bind(JSON.stringify(rows),new Date(now).toISOString()).run();
  if(result.meta.changes!==rows.length)throw new Error('商品调用记录已变化，请重新预览');
}
