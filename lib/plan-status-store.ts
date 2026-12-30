import type {Plan,PlanState} from './replenishment';
import {isPlanState,planKey,PlanStatusConflict,type PlanStatusEvent,type StatusControl,type StatusStore} from './plan-status.ts';

type ControlRow={plan_key:string;revision:number;manual:PlanState|null;fallback:PlanState;synced:PlanState|null;snapshot:string};
export async function readStatusControls(db:D1Database,store:StatusStore):Promise<StatusControl[]>{
  const rows=await db.prepare('SELECT plan_key,revision,manual,fallback,synced,snapshot FROM plan_status_control WHERE store_id=? AND client_id=?')
    .bind(store.id,store.client_id).all<ControlRow>();
  return rows.results.map(row=>({key:row.plan_key,revision:row.revision,manual:row.manual,
    fallback:row.fallback,synced:row.synced,snapshot:JSON.parse(row.snapshot)}));
}

export const liveRunSql="COALESCE((SELECT json_extract(value,'$.run') FROM monitor_state WHERE key=?),'')";
export async function commitPlanStatus(db:D1Database,store:StatusStore,plan:Plan,snapshot:Plan,run:string,
  action:'manual'|'restore',status:unknown,revision:number,actor:{userId:string;email:string},localVersion:number|null){
  if(!actor.userId||!actor.email)throw Error('无法识别操作账号');
  if(revision!==(plan.statusRevision??0))throw new PlanStatusConflict('计划状态已更新，请重新核对');
  if(action==='restore'&&plan.statusMode!=='manual')throw new PlanStatusConflict('计划已在跟随同步');
  if(action==='manual'&&!isPlanState(status))throw Error('计划状态无效');
  const manual=action==='manual'?status as PlanState:null;
  const next=manual??plan.syncedStatus??plan.status,key=planKey(plan);
  const now=new Date().toISOString();
  // The control revision, local receipt version and published generation must all
  // match the server's read. Never commit a stale previous state to the audit trail.
  const scope=[store.id,store.client_id,key];
  const write=db.prepare(`INSERT INTO plan_status_control(store_id,client_id,plan_key,revision,manual,fallback,synced,snapshot)
    SELECT ?,?,?,?, ?,?,?,? WHERE ${liveRunSql}=?
      AND COALESCE((SELECT revision FROM plan_status_control WHERE store_id=? AND client_id=? AND plan_key=?),0)=?
      AND (SELECT json_extract(value,'$.version') FROM monitor_state WHERE key=?) IS ?
    ON CONFLICT(store_id,client_id,plan_key) DO UPDATE SET revision=excluded.revision,manual=excluded.manual,
      fallback=excluded.fallback,synced=excluded.synced,snapshot=excluded.snapshot`)
    .bind(...scope,revision+1,manual,next,plan.syncedStatus??null,JSON.stringify(snapshot),
      'fbo-live:'+store.client_id,run,...scope,revision,'plan:'+key,localVersion);
  const audit=db.prepare(`INSERT INTO plan_status_audit(store_id,client_id,plan_key,action,before_status,after_status,subject,actor,at)
    SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1`).bind(...scope,action,plan.status,next,actor.userId,actor.email,now);
  const [saved]=await db.batch([write,audit]);
  if(saved.meta.changes!==1)throw new PlanStatusConflict('计划或同步数据已更新，请重新核对');
  return {...plan,status:next,statusMode:manual?'manual' as const:'auto' as const,statusRevision:revision+1};
}

export async function readStatusHistory(db:D1Database,store:StatusStore,key:string,before?:number){
  const result=await db.prepare(`SELECT id,plan_key AS planId,action,before_status AS before,after_status AS after,actor,at
    FROM plan_status_audit WHERE store_id=? AND client_id=? AND plan_key=? AND id<? ORDER BY id DESC LIMIT 31`)
    .bind(store.id,store.client_id,key,before??Number.MAX_SAFE_INTEGER).all<PlanStatusEvent>();
  const events=result.results.slice(0,30);
  return {events,next:result.results.length>30?events[29].id:null};
}
