import {authorize,compareState,failure,readState,reply,stateRange} from './server';
import {isWorkspaceOwner} from './account-permissions-server';
import {ledger} from './sites-reports';
import {today} from './report-jobs';

// Keep manual entries outside immutable, periodically replaced report snapshots.
const prefix='workbench:fx:daily:';
type Edit=[string,string,number|null,number];
type DailyRate={day:string;rate:number;revision:string;history:Edit[]};

export async function dailyFx(req:Request){
  try{
    const user=await authorize(req);
    const canEdit=await isWorkspaceOwner(user);
    const day=today();
    if(req.method==='POST'){
      if(!canEdit||req.headers.get('origin')!==new URL(req.url).origin)
        return reply({error:'仅工作台管理员可录入汇率'},403);
      const form=await req.formData();
      const raw=form.get('rate');
      if(form.get('day')!==day)return reply({error:'只能录入北京时间当天的汇率，请刷新页面'},400);
      if(typeof raw!=='string'||!/^\d{1,6}(?:\.\d{1,8})?$/.test(raw)||Number(raw)<=0)
        return reply({error:'请输入大于 0 的汇率，最多 8 位小数'},400);
      const {id,meta}=await ledger();
      const key=prefix+day;
      const previous=await readState<DailyRate>(key);
      const conflict=()=>reply({error:'账本或汇率已更新，请刷新后核对'},409);
      if(form.get('revision')!==(previous?.revision??id))return conflict();
      const before=previous?.rate??meta['/fx']?.rates?.[day]??null;
      const rate=Number(raw);
      if(rate===before)return reply({error:'汇率未变化'},400);
      const time=new Date(Date.now()+8*3600000).toISOString().replace('Z','+08:00');
      const entry:DailyRate={day,rate,revision:crypto.randomUUID(),
        history:[[time,day,before,rate],...(previous?.history??[])]};
      if(!await compareState(key,entry,previous))return conflict();
      return reply({day,rate});
    }
    const {id,meta}=await ledger();
    const fx=meta['/fx']??{};
    const calendar={...fx.calendar};
    const rates={...fx.rates};
    calendar[day]??=meta['/workbench-context']?.bizCalendar?.[day]??'—';
    const entries=await stateRange<DailyRate>(prefix);
    const manual=entries.map(row=>row.day);
    let revision=id;
    for(const row of entries){
      calendar[row.day]??='—';
      rates[row.day]=row.rate;
      if(row.day===day)revision=row.revision;
    }
    const history=[...entries.reverse().flatMap(row=>row.history),...(fx.history??[])];
    return reply({calendar,rates,history,today:day,manual,canEdit,revision});
  }catch(e){return failure(e)}
}
