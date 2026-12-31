import {env} from 'cloudflare:workers';
import {authorize,failure,reply,stateRange} from './server';
import {isWorkspaceOwner} from './account-permissions-server';
import {ledger} from './sites-reports';
import {today} from './report-jobs';

// Keep manual entries outside immutable, periodically replaced report snapshots.
const prefix='workbench:fx:daily:';
type Edit=[string,string,number|null,number];
type DailyRate={day:string;rate:number;revision:string;history:Edit[]};
const conflict=()=>reply({error:'账本或汇率已更新，请刷新后核对'},409);

// Guard the entire batch, including absent rows and the active ledger, in a
// single SQLite statement. A concurrent edit leaves all selected dates intact.
async function save(id:string,changes:{key:string;previous:string|null;value:string}[]){
  const result=await env.DB!.prepare(`
    WITH edits AS MATERIALIZED (
      SELECT json_extract(value,'$.key') k,json_extract(value,'$.previous') old,
             json_extract(value,'$.value') v FROM json_each(?)
    )
    INSERT INTO monitor_state(key,value,updated_at)
    SELECT k,v,? FROM edits
    WHERE (SELECT value FROM monitor_state WHERE key='ledger:v1:active')=?
      AND NOT EXISTS (SELECT 1 FROM edits e LEFT JOIN monitor_state m ON m.key=e.k
        WHERE json_extract(m.value,'$.revision') IS NOT e.old)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
  `).bind(JSON.stringify(changes),new Date().toISOString(),id).run();
  return result.meta.changes===changes.length;
}

// Use the same manual overrides as the daily rate editor, without loading unrelated history.
export async function periodRates(base:Record<string,number>|undefined,first:string,last:string){
  const rates={...base};
  for(const row of await stateRange<DailyRate>(prefix,first,last+'~'))rates[row.day]=row.rate;
  return rates;
}

export async function dailyFx(req:Request){
  try{
    const user=await authorize(req);
    const canEdit=await isWorkspaceOwner(user);
    const day=today();
    if(req.method==='POST'&&(!canEdit||req.headers.get('origin')!==new URL(req.url).origin))
      return reply({error:'仅工作台管理员可录入汇率'},403);
    const {id,meta}=await ledger();
    const fx=meta['/fx']??{};
    const entries=await stateRange<DailyRate>(prefix);
    const byDay=new Map(entries.map(row=>[row.day,row]));
    if(req.method==='POST'){
      const form=await req.formData();
      const batch=form.get('changes');
      if((batch!=null||form.has('ledger'))&&form.get('ledger')!==id)return conflict();
      const edits=batch==null?[Object.fromEntries(form)]:JSON.parse(String(batch));
      if(!Array.isArray(edits)||!edits.length||edits.length>366)return reply({error:'每次可保存 1 至 366 天'},400);
      const seen=new Set<string>(),changes=[];
      const time=new Date(Date.now()+8*3600000).toISOString().replace('Z','+08:00');
      for(const edit of edits){
        const d=edit?.day,raw=edit?.rate;
        if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||d<'1900-01-01'||d>day||
            !Number.isFinite(Date.parse(d))||!new Date(d).toISOString().startsWith(d)||seen.has(d))
          return reply({error:'日期无效、重复或晚于北京时间今天'},400);
        seen.add(d);
        if(typeof raw!=='string'||!/^\d{1,6}(?:\.\d{1,8})?$/.test(raw)||Number(raw)<=0)
          return reply({error:'请输入大于 0 的汇率，最多 8 位小数'},400);
        const previous=byDay.get(d);
        if(edit.revision!==(previous?.revision??id))return conflict();
        const before=previous?.rate??fx.rates?.[d]??null;
        const rate=Number(raw);
        if(rate===before)return reply({error:'汇率未变化'},400);
        const entry:DailyRate={day:d,rate,revision:crypto.randomUUID(),
          history:[[time,d,before,rate],...(previous?.history??[])]};
        changes.push({key:prefix+d,previous:previous?.revision??null,value:JSON.stringify(entry)});
      }
      if(!await save(id,changes))return conflict();
      return reply({day:edits[0].day,rate:Number(edits[0].rate),count:changes.length});
    }
    const calendar={...meta['/workbench-context']?.bizCalendar,...fx.calendar};
    const rates={...fx.rates};
    const revisions:Record<string,string>={};
    calendar[day]??='—';
    for(const row of entries){
      rates[row.day]=row.rate;
      revisions[row.day]=row.revision;
    }
    for(const d of Object.keys(rates))calendar[d]??='—';
    const history=[...entries.flatMap(row=>row.history).sort((a,b)=>b[0].localeCompare(a[0])),...(fx.history??[])];
    return reply({calendar,rates,history,today:day,manual:Object.keys(revisions),canEdit,revision:revisions[day]??id,revisions,ledger:id});
  }catch(e){return failure(e)}
}
