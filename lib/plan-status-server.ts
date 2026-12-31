import {env} from 'cloudflare:workers';
import {compareState,readState,type Store} from './server';
import type {StockSnapshot} from './inventory-types';
import {pending} from './replenishment';
import {deductionKey,deductionPrefix,reconcileInbound,type DeductionSetting} from './inbound-deductions';
import {clusterLinks,initialDirectory,type DirectorySnapshot} from './cluster-directory';
import type {SyncedOrder} from './fbo-sync';
import type {Plan} from './replenishment';
import {PlanStatusConflict,projectPlanStatuses,type StatusControl} from './plan-status';
import {commitPlanStatus,readStatusControls,readStatusHistory} from './plan-status-store';
export {PlanStatusConflict} from './plan-status';

function database(){if(!env.DB)throw Error('补货计划数据库不可用');return env.DB;}
export function storeStatusControls(store:Store){return readStatusControls(database(),store);}

// Resolve the roster and its pointer in one D1 read transaction. This also supports
// the just-completed staging generation before its atomic publication.
async function sourceData(store:Store,stage?:string){
  const db=database(),prefix='fbo-orders:'+store.client_id+':',live='fbo-live:'+store.client_id;
  const [pointer,local,orders,stock,directory]=await db.batch([
    db.prepare('SELECT value FROM monitor_state WHERE key=?').bind(live),
    db.prepare("SELECT value FROM monitor_state WHERE key>='plan:' AND key<'plan;' AND value->>'$.storeId'=?").bind(store.id),
    db.prepare(`WITH generation AS (SELECT ?||COALESCE(?,(SELECT value->>'$.run' FROM monitor_state WHERE key=?))||':' AS prefix)
      SELECT m.value FROM generation g JOIN monitor_state m ON m.key>=g.prefix AND m.key<g.prefix||char(65535)`).bind(prefix,stage??null,live),
    db.prepare('SELECT value FROM monitor_state WHERE key=?').bind('inventory:'+store.id),
    db.prepare('SELECT value FROM monitor_state WHERE key=?').bind('fbo-clusters:'+store.client_id),
  ]);
  function unpack<T>(result:D1Result<unknown>):T[]{return (result.results as {value:string}[]).map(row=>JSON.parse(row.value));}
  const run=unpack<{run:string}>(pointer)[0]?.run??'';
  const localPlans=unpack<Plan>(local),inventory=unpack<StockSnapshot>(stock)[0];
  const dirs=unpack<DirectorySnapshot>(directory)[0];
  const links=clusterLinks(dirs?.entries??initialDirectory,inventory?.items??[]);
  return {run,localPlans,inventory,orders:unpack<SyncedOrder>(orders),links};
}

async function storeProjection(store:Store){
  const [data,controls]=await Promise.all([sourceData(store),storeStatusControls(store)]);
  const local=data.localPlans.map(p=>({...p,cluster:data.links.planCluster(p.cluster)}));
  return {...projectPlanStatuses(store,data.orders,local,data.links.supplyIds,controls),controls,data};
}
export async function setDeduction(store:Store,id:string,revision:number,ignored:boolean){
  const view=await storeProjection(store);
  const plans=reconcileInbound(store,view.plans,view.data.inventory,view.data.links.stockIds,[]);
  const plan=plans.find(p=>deductionKey(p)===id);
  if(!plan||!store.enabled||!pending(plan))throw new PlanStatusConflict('待入库计划已变化，请刷新后重试');
  const key=deductionPrefix(store)+id;
  const previous=await readState<DeductionSetting>(key);
  const next={key:id,ignored,revision:revision+1};
  if((previous?.revision??0)!==revision||!await compareState(key,next,previous)){
    throw new PlanStatusConflict('抵扣设置已变化，请刷新后重试');
  }
  return next;
}

export async function changePlanStatus(store:Store,id:string,action:'manual'|'restore',status:unknown,revision:number,actor:{userId:string;email:string}){
  const view=await storeProjection(store);
  const plan=view.byKey.get(id);
  if(!plan)throw Error('补货计划不存在或已变化，请刷新后重试');
  const local=view.data.localPlans.find(p=>p.id===id);
  const previousSnapshot=view.controls.find(c=>c.key===id)?.snapshot;
  const snapshot=view.observed.get(id)??(previousSnapshot?.source?previousSnapshot:local)??previousSnapshot??plan;
  return commitPlanStatus(database(),store,plan,snapshot,view.data.run,action,status,revision,actor,local?.version??null);
}
export async function planStatusHistory(store:Store,id:string,before?:number){
  const view=await storeProjection(store),plan=view.byKey.get(id);
  if(!plan)throw Error('补货计划不存在或已变化，请刷新后重试');
  return {plan,...await readStatusHistory(database(),store,id,before)};
}

export async function publishPlanSupplyRun(store:Store,live:{run:string;at:string;count:number;schema:number}){
  const db=database(),controls=await storeStatusControls(store),liveKey='fbo-live:'+store.client_id;
  const statements=[db.prepare(`INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
    WHERE monitor_state.value->>'$.run'<=excluded.value->>'$.run'`).bind(liveKey,JSON.stringify(live),live.at)];
  if(controls.length){
    // Keep observations for controlled rows across pruning. The sync writer never has
    // a code path to modify manual, fallback or revision.
    const [previous,next]=await Promise.all([sourceData(store),sourceData(store,live.run)]);
    const project=(data:typeof next,entries:StatusControl[])=>projectPlanStatuses(store,data.orders,data.localPlans,data.links.supplyIds,entries);
    const prev=project(previous,controls);
    const fresh=project(next,controls.map(c=>({...c,snapshot:prev.observed.get(c.key)??c.snapshot})));
    const updates=controls.flatMap(c=>{
      const p=fresh.observed.get(c.key)??prev.observed.get(c.key);
      return p?[[c.key,p.status,p]]:[];
    });
    for(let i=0;i<updates.length;i+=100){
      statements.push(db.prepare(`WITH observations AS (SELECT value->>0 AS k,value->>1 AS st,value->2 AS snapshot FROM json_each(?))
        UPDATE plan_status_control AS c SET synced=o.st,snapshot=o.snapshot FROM observations o
        WHERE c.store_id=? AND c.client_id=? AND c.plan_key=o.k
        AND (SELECT value->>'$.run' FROM monitor_state WHERE key=?)=?`)
        .bind(JSON.stringify(updates.slice(i,i+100)),store.id,store.client_id,liveKey,live.run));
    }
  }
  const [published]=await db.batch(statements);
  if(!published.meta.changes)throw new PlanStatusConflict('已有更新的供货单同步结果');
}
