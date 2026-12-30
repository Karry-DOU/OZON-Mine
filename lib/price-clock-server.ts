import {env} from 'cloudflare:workers';
import {compareState,readState} from './server';
import type {PricePlan} from './price-update';
import type {PriceClockRow} from './price-clock';

const db=()=> (env as unknown as {DB:D1Database}).DB;
export const priceClockStatus='price-clock-status';
export async function pricePlanCas(next:PricePlan,old:PricePlan){
 const key='price-update:'+next.id;
 if(next.status!=='scheduled'||old.status!=='preview')return compareState(key,next,old);
 const due=next.scheduledAt!,after=JSON.stringify(next),before=JSON.stringify(old);
 // A single transaction arbitrates immediate confirmation, scheduling and duplicate slots.
 const d=db();
 const [result]=await d.batch([
  d.prepare(`UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND value=? AND NOT EXISTS (
    SELECT 1 FROM price_clock_queue q JOIN monitor_state m ON m.key='price-update:'||q.id,
    json_each(m.value,'$.items') a, json_each(?,'$.items') b
    WHERE (q.due=? OR (q.due%86400000=?%86400000 AND
        ((json_extract(m.value,'$.daily')=1 AND (?=1 OR q.due<=?)) OR (?=1 AND q.due>=?))))
      AND json_extract(m.value,'$.status') IN ('scheduled','running')
      AND json_extract(a.value,'$.state')='ready' AND json_extract(b.value,'$.state')='ready'
      AND json_extract(a.value,'$.clientId')=json_extract(b.value,'$.clientId')
      AND json_extract(a.value,'$.offer')=json_extract(b.value,'$.offer'))`)
    .bind(after,new Date().toISOString(),key,before,after,due,due,Number(!!next.daily),due,Number(!!next.daily),due),
  d.prepare(`INSERT OR IGNORE INTO price_clock_queue(id,owner,due)
    SELECT ?,?,? FROM monitor_state WHERE key=? AND value=?`).bind(next.id,next.owner,due,key,after),
 ]);
 return result.meta.changes===1;
}
export async function duePricePlans(){
 const rows=await db().prepare(`SELECT q.id FROM price_clock_queue q
    JOIN monitor_state m ON m.key='price-update:'||q.id
    WHERE q.due<=? AND json_extract(m.value,'$.status') IN ('scheduled','running')
    ORDER BY q.due,q.id`).bind(Date.now()).all<{id:string}>();
 return rows.results.map(r=>r.id);
}
export async function scheduledPlan(id:string){
 const q=await db().prepare('SELECT owner,due FROM price_clock_queue WHERE id=? AND due<=?')
  .bind(id,Date.now()).first<{owner:string;due:number}>();
 if(!q)return null;
 const plan=await readState<PricePlan>('price-update:'+id);
 return plan&&plan.owner===q.owner&&plan.scheduledAt===q.due&&plan.id===id?plan:null;
}
export async function clockList(owner:string){
 const records=await db().prepare(`WITH history AS (
    SELECT q.id,q.due,m.value,json_extract(m.value,'$.status') AS status FROM price_clock_queue q
    JOIN monitor_state m ON m.key='price-update:'||q.id WHERE q.owner=? AND json_extract(m.value,'$.owner')=?
  ), chosen AS (
    SELECT * FROM history WHERE status IN ('scheduled','running')
    UNION ALL SELECT * FROM (SELECT * FROM history WHERE status NOT IN ('scheduled','running') ORDER BY due DESC LIMIT 30)
  )
  SELECT h.id,h.due,h.status,json_extract(h.value,'$.daily') AS daily,json_extract(h.value,'$.dailyParent') AS dailyParent,
    json_extract(h.value,'$.scheduleError') AS error,
    count(*) AS count, count(json_extract(i.value,'$.submittedTarget')) AS submitted,
    sum(json_extract(i.value,'$.state')='success') AS synced,
    sum(json_extract(i.value,'$.state') IN ('pending','expired','sending')) AS pending,
    sum(json_extract(i.value,'$.state')='failed') AS failed,
    sum(json_extract(i.value,'$.state')='skipped') AS skipped
  FROM chosen h,json_each(h.value,'$.items') i GROUP BY h.id
  ORDER BY h.status IN ('scheduled','running') DESC,
    CASE WHEN h.status IN ('scheduled','running') THEN h.due ELSE -h.due END`).bind(owner,owner).all<PriceClockRow>();
 return {records:records.results,last:await readState<{at:number}>(priceClockStatus)};
}

// The clock advances a rule and records a distinct execution in one D1 transaction.
// A cancellation or another worker changing the rule invalidates this whole attempt.
export async function advanceDaily(parent:PricePlan,child:PricePlan){
 if(!parent.daily||child.dailyParent!==parent.id||child.owner!==parent.owner||!child.scheduledAt)throw Error('定时记录无效');
 const d=db(),after=child.scheduledAt+86400000,at=new Date().toISOString();
 const key='price-update:'+parent.id,runKey='price-update:'+child.id;
 const [result]=await d.batch([
  d.prepare(`INSERT OR IGNORE INTO monitor_state(key,value,updated_at)
    SELECT ?,?,? FROM monitor_state WHERE key=? AND value=?`)
   .bind(runKey,JSON.stringify(child),at,key,JSON.stringify(parent)),
  d.prepare(`INSERT OR IGNORE INTO price_clock_queue(id,owner,due)
    SELECT ?,?,? FROM monitor_state WHERE key=?`).bind(child.id,child.owner,child.scheduledAt,runKey),
  d.prepare(`UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND value=?
    AND EXISTS(SELECT 1 FROM monitor_state WHERE key=?)`)
    .bind(JSON.stringify({...parent,scheduledAt:after}),at,key,JSON.stringify(parent),runKey),
  d.prepare(`UPDATE price_clock_queue SET due=? WHERE id=? AND due=? AND
    EXISTS(SELECT 1 FROM monitor_state WHERE key=? AND json_extract(value,'$.scheduledAt')=?)`)
    .bind(after,parent.id,parent.scheduledAt!,key,after),
 ]);
 return result.meta.changes===1;
}
