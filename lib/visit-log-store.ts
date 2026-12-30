import {anonymousVisitor,isVisitModule,type VisitModule,type VisitPage} from './visit-log.ts';

const oneDayMs=86_400_000;
const uuid=/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

type VisitEvent={
  eventId:string;
  module:VisitModule;
  user:{userId:string;email:string}|null;
};
export async function recordVisit(db:D1Database, event:VisitEvent, now=new Date()):Promise<void>{
  if(!isVisitModule(event.module)||!uuid.test(event.eventId))throw new Error('访问事件格式无效');
  if(event.user&&(!event.user.userId.trim()||!event.user.email.trim()))throw new Error('缺少已验证的访问账号');
  const account=event.user?.email.trim().toLowerCase()??null;
  await db.prepare(`INSERT INTO page_visit(event_id,visited_at,user_id,account,module)
    VALUES (?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING`)
    .bind(event.eventId.toLowerCase(),now.getTime(),event.user?.userId??null,account,event.module).run();
}

export class VisitQueryError extends Error {}

// Beijing calendar boundaries, independent of the Worker or viewer's local time zone.
function dayStart(value:string):number {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new VisitQueryError('请输入有效日期');
  const utc=Date.parse(value+'T00:00:00.000Z');
  if(!Number.isFinite(utc)||new Date(utc).toISOString().slice(0,10)!==value)throw new VisitQueryError('请输入有效日期');
  return utc-8*3_600_000;
}

function readCursor(cursor:string):[number,number] {
  const match=/^(0|[1-9]\d{0,15})\.([1-9]\d{0,15})$/.exec(cursor);
  if(!match)throw new VisitQueryError('分页位置无效，请返回第一页');
  const at=Number(match[1]),id=Number(match[2]);
  if(!Number.isSafeInteger(at)||!Number.isSafeInteger(id))throw new VisitQueryError('分页位置无效，请返回第一页');
  return [at,id];
}

type StoredVisit={id:number;visited_at:number;account:string|null;module:VisitModule};
export async function queryVisits(db:D1Database,params:URLSearchParams):Promise<VisitPage> {
  const filters:string[]=[];
  const args:(string|number)[]=[];
  const from=params.get('from'),to=params.get('to');
  const start=from?dayStart(from):null,end=to?dayStart(to)+oneDayMs:null;
  if(start!==null&&end!==null&&start>=end)throw new VisitQueryError('开始日期不能晚于结束日期');
  if(start!==null){filters.push('visited_at>=?');args.push(start);}
  if(end!==null){filters.push('visited_at<?');args.push(end);}

  const account=params.get('account')?.trim();
  if(account===anonymousVisitor)filters.push('account IS NULL');
  else if(account){
    if(account.length>320)throw new VisitQueryError('账号过长');
    filters.push('account=?');args.push(account.toLowerCase());
  }
  const moduleName=params.get('module');
  if(moduleName){
    if(!isVisitModule(moduleName))throw new VisitQueryError('页面或模块无效');
    filters.push('module=?');args.push(moduleName);
  }
  const cursor=params.get('cursor');
  if(cursor){
    filters.push('(visited_at,id)<(?,?)');
    args.push(...readCursor(cursor));
  }
  const pageSize=params.get('pageSize')??'30';
  if(!/^(?:[1-9]\d?|100)$/.test(pageSize))throw new VisitQueryError('每页记录数须为 1 至 100');
  const limit=Number(pageSize);
  const where=filters.length?'WHERE '+filters.join(' AND '):'';
  const result=await db.prepare(`SELECT id,visited_at,account,module FROM page_visit
    ${where} ORDER BY visited_at DESC,id DESC LIMIT ?`).bind(...args,limit+1).all<StoredVisit>();
  const page=result.results.slice(0,limit);
  const last=page.at(-1);
  return {
    rows:page.map(r=>({id:r.id,at:new Date(r.visited_at).toISOString(),account:r.account??anonymousVisitor,module:r.module})),
    nextCursor:result.results.length>limit&&last?`${last.visited_at}.${last.id}`:null,
  };
}
