'use client';
import {useClock} from './use-clock';
import {useState,useEffect} from 'react';
import {CalendarClock,ChevronDown,Plus,Trash2,Clock3,Pause,Play,History} from 'lucide-react';
import {FilterSelect} from './filter-select';
import {days,hh,describe,windowAt,timing,running,hour,type Ad,type Rule,type Book,type Slot,beijing} from '../lib/ad-schedule';
import './ad-timing.css';

type Shop={id:string;name:string;enabled:boolean;configured:boolean};
type View=Omit<Book,'rules'>&{rules:(Rule&{disconnected:boolean})[];heartbeat?:{at:number}};
const weekdays=[1,2,3,4,5],weekend=[6,7],every=[...weekdays,...weekend];
const blank=():Slot=>({days:every,start:9,end:22});
const date=(at:number)=>new Date(at).toLocaleString('zh-CN',{timeZone:beijing,hourCycle:'h23',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
async function send<T=View>(store:string,action:string,fields={},signal?:AbortSignal){
 const response=await fetch('/api/ad-schedule',{signal,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({store,action,...fields})});
 const data=await response.json() as T & {error?:string};
 if(!response.ok)throw Error(data.error||'读取失败，请刷新');
 return data;
}
export function AdTiming({shops,store,alerts}:{shops:Shop[];store:string;alerts:string[]}){
 const [opened,setOpened]=useState(false),[chosen,choose]=useState('');
 const list=shops.filter(s=>store==='all'||store===s.id);
 const shop=list.find(s=>s.id===chosen)??list.find(s=>alerts.includes(s.id))??list.find(s=>s.configured&&s.enabled)??list[0];
 return <section className="panel ad-timing">
  <div className="at-line"><button className="at-toggle" aria-expanded={opened} onClick={()=>setOpened(!opened)}><CalendarClock size={21}/>定时投放<ChevronDown size={17} style={{transform:opened?'rotate(180deg)':''}}/></button>
   {!opened&&<><span className="at-meta">按周安排 CPC 商品广告 · 北京时间</span>{list.some(s=>alerts.includes(s.id))&&<span className="badge amber">执行异常 · 查看记录</span>}
   <button className="button small at-right" onClick={()=>setOpened(true)}>管理时段</button></>}
   {opened&&shop&&<div className="at-right"><FilterSelect aria-label="投放店铺" value={shop.id} onValueChange={choose}>{list.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</FilterSelect></div>}
  </div>
  {opened&&(shop?<Schedule key={shop.id} shop={shop}/>:<p>请先添加店铺</p>)}
 </section>;
}

function Schedule({shop}:{shop:Shop}){
 const [view,setView]=useState<View>(),[busy,setBusy]=useState(true),[error,fail]=useState(''),[message,note]=useState('');
 const [choices,setChoices]=useState<{ads:Ad[];account:string;seller:string}>(),[ids,select]=useState<string[]>([]),[editing,edit]=useState(''),[query,search]=useState('');
 const [slots,update]=useState<Slot[]>([blank()]);
 const [confirm,setConfirm]=useState<Rule>();
 async function task(fn:()=>Promise<void>){
  setBusy(true);fail('');note('');
  try{await fn();}catch(cause){const e=cause instanceof Error?cause:new Error(String(cause));fail(e.message);}finally{setBusy(false);}
 }
 function refresh(){return task(async()=>{setView(await send(shop.id,'view'));setConfirm(undefined);setChoices(undefined);});}
 useEffect(()=>{
   const ac=new AbortController();let active=true;
   send(shop.id,'view',{},ac.signal).then(v=>{if(active)setView(v)}).catch(e=>{if(active)fail(e.message)}).finally(()=>{if(active)setBusy(false)});
   return ()=>{active=false;ac.abort()};
 },[shop.id]);
 function start(r?:Rule){
  void task(async()=>{
   const data=await send<NonNullable<typeof choices>>(shop.id,'choices');
   edit(r?.id??'');select(r?.ads.map(a=>a.id)??[]);search('');update(r?.slots??[blank()]);setChoices(data);
  });
 }
 function change(action:string,id?:string){
  if(action==='pause'&&!window.confirm('只停止定时操作，正在投放的广告会继续产生费用。如需停投，请到 Ozon 关闭。确认暂停规则？'))return;
  if(action==='delete'&&!window.confirm('删除此规则？不改变当前广告状态。'))return;
  void task(async()=>{
   const extra=action==='save'?{...timing({zone:beijing,slots}),ids,account:choices?.account,seller:choices?.seller}:{confirm:action==='enable'&&confirm?.id===id};
   const next=await send(shop.id,action,{version:view?.version,id,...extra});
   setView(next);setConfirm(undefined);setChoices(undefined);
   note(action==='save'?'已保存，确认启用后才会执行':action==='enable'?'已启用，等待云端检查':action==='pause'?'规则已暂停，平台状态未改变':'已删除规则');
  });
 }
 const occupied=new Set(view?.rules.filter(r=>r.id!==editing).flatMap(r=>r.ads.map(a=>a.id)));
 const allowed=choices?.ads.filter(a=>!occupied.has(a.id))??[];
 const missing=ids.filter(id=>!allowed.some(a=>a.id===id));
 const shown=allowed.filter(a=>(a.title+' '+a.id).toLowerCase().includes(query.toLowerCase().trim()));
 const patch=(i:number,p:Partial<Slot>)=>update(slots.map((s,k)=>k===i?{...s,...p}:s));
 const hourSelect=(s:Slot,i:number,field:'start'|'end')=><FilterSelect aria-label={field==='start'?'开启时间':'关闭时间'} value={s[field]} onValueChange={h=>patch(i,{[field]:Number(h),fullDay:undefined})}>{Array.from({length:field==='start'?24:25},(_,j)=><option key={j} value={j}>{hh(j)}</option>)}</FilterSelect>;
 const connected=shop.enabled&&shop.configured;
 const heartbeat=view?.heartbeat?.at;
 const now=useClock(true,30000);
 const stale=!heartbeat||now-heartbeat>90*60000;
 const target=confirm&&windowAt(confirm,(Math.floor(now/hour)+1)*hour);
 return <div className="at-block">
  <div className="at-line"><span className="at-meta"><Clock3 size={16}/> 北京时间每小时整点检查 · {heartbeat?'上次检查 '+date(heartbeat):'尚无检查记录'}</span>
   {!choices&&!confirm&&<><button className="button small at-right" disabled={busy} onClick={refresh}>刷新记录</button>
   <button className="button primary small" disabled={busy||!view||!connected} onClick={()=>start()}><Plus size={16}/>新建规则</button></>}
  </div>
  {!connected&&<p role="alert">请先启用店铺并连接 Performance API。</p>}
  {stale&&view&&<p role="alert">{heartbeat?'云端已超过 90 分钟未检查':'尚未收到云端定时任务的检查记录'}，暂时无法启用新规则。请检查每小时的投放任务，恢复后点击「刷新记录」。已有广告请以 Ozon 实际状态为准。</p>}
  {choices?<fieldset disabled={busy} className="at-form">
   <div className="at-line"><b>{editing?'编辑规则':'新建规则'} · {shop.name}</b><span className="badge blue at-right">北京时间 UTC+8</span></div>
   <div className="at-line"><b>选择活动 · {ids.length} / 20</b><input type="search" className="at-right" value={query} onChange={e=>search(e.target.value)} placeholder="搜索活动或编号"/></div>
   <div className="at-choices">{shown.map(a=><label key={a.id}><input type="checkbox" checked={ids.includes(a.id)} disabled={!ids.includes(a.id)&&ids.length>=20} onChange={e=>select(e.target.checked?[...ids,a.id]:ids.filter(x=>x!==a.id))}/><span>{a.title} · {a.id}</span><span className={'badge at-right '+(a.state===running?'blue':'gray')}>{a.state===running?'投放中':'已关闭'}</span></label>)}
    {!shown.length&&<p>无匹配活动。仅列出可用且未绑定其他规则的手动创建 CPC 商品广告。</p>}</div>
   {!!missing.length&&<button className="button small" onClick={()=>select(ids.filter(id=>!missing.includes(id)))}>移除不可用活动 {missing.join('、')}</button>}
   {slots.map((s,i)=><div className="at-slot" key={i}>
    <div className="at-line"><b>时段 {i+1}</b>{[every,weekdays,weekend].map((d,j)=><button key={j} className="at-chip" aria-pressed={s.days.join()===d.join()} onClick={()=>patch(i,{days:d})}>{['每天','工作日','周末'][j]}</button>)}
    {slots.length>1&&<button className="button small at-right" aria-label="删除时段" onClick={()=>update(slots.filter((_,k)=>k!==i))}><Trash2 size={16}/></button>}</div>
    <div className="at-line"><div className="at-days">{days.map((d,k)=><button key={k} aria-label={'周'+d} aria-pressed={s.days.includes(k+1)} onClick={()=>patch(i,{days:s.days.includes(k+1)?s.days.filter(x=>x!==k+1):[...s.days,k+1].sort()})}>{d}</button>)}</div>
    <div className="at-line">开启 {hourSelect(s,i,'start')} {s.end<=s.start?'次日关闭':'关闭'} {hourSelect(s,i,'end')}</div></div>
   </div>)}
   <div className="at-line"><button className="button small" disabled={slots.length>=8} onClick={()=>update([...slots,blank()])}>＋ 添加时段</button><button className="button small at-right" onClick={()=>{setChoices(undefined);fail('');}}>取消</button><button className="button primary small" disabled={!ids.length||!!missing.length} onClick={()=>change('save',editing)}>保存为停用规则</button></div>
  </fieldset>:confirm&&target?<div className="at-card">
   <b>确认启用 · {shop.name} · {confirm.ads.length} 个活动</b>
   <div>{confirm.ads.map(a=>a.title+'（'+a.id+'）').join('、')}</div>
   <div>北京时间 · {confirm.slots.map(describe).join('；')}</div>
   <strong>下个整点预计{target.on?'开启':'关闭'}。时段内开启，时段外关闭，投放会产生实际费用。</strong>
   <span>沿用平台预算与出价。云端执行可能延迟，手动调整前请先暂停规则。</span>
   <div className="at-line"><button disabled={busy} className="button small" onClick={()=>{setConfirm(undefined);fail('');}}>取消</button><button disabled={busy||stale} className="button primary small" onClick={()=>change('enable',confirm.id)}>确认启用定时投放</button></div>
  </div>:<>
  {view?.rules.length===0&&<p className="at-meta">暂无规则 · 创建后需确认启用</p>}
  {view?.rules.map(r=>{
   const w=windowAt(r,now);
   return <div key={r.id} className="at-card">
    <div className="at-line"><span className={'badge '+(r.enabled?'blue':'gray')}>{r.enabled?'规则已启用':'已停用'}</span><b>{r.ads.length} 个活动 · 北京时间</b>
     <div className="at-line at-right">{r.enabled?<button disabled={busy} className="button small" onClick={()=>change('pause',r.id)}><Pause size={14}/>暂停规则</button>:<>
     <button disabled={busy} className="button small" onClick={()=>change('delete',r.id)}>删除</button><button disabled={busy||!connected} className="button small" onClick={()=>start(r)}>编辑</button><button className="button small primary" disabled={busy||r.disconnected||stale} onClick={()=>{setConfirm(r);note('');fail('');}}><Play size={14}/>启用</button></>}</div>
    </div>
    <div>{r.slots.map(describe).join('；')}</div>
    {r.disconnected&&<strong role="alert">连接变化，请核对平台并重新设置</strong>}
    {r.enabled&&<div className="at-meta">当前计划{(r.startAt??0)>now?'等待首次整点检查':w.on?'开启':'关闭'} · {(r.startAt??0)>now?date(r.startAt!)+' 首次执行':date(w.next)+' 切换为'+(w.on?'关闭':'开启')}</div>}
    {r.ads.map(a=><div key={a.id} className="at-line"><span>{a.title} · {a.id}</span>{r.enabled&&<span className={'badge at-right '+(a.last&&!a.last.ok?'amber':'gray')}>{a.last?.message||'等待检查'}</span>}</div>)}
   </div>;
  })}</>}
  {busy&&<span role="status">处理中…</span>}{error&&<div role="alert">{error} <button className="button small" disabled={busy} onClick={refresh}>重新加载</button></div>}{message&&<span role="status">{message}</span>}
  {!!view?.log.length&&<details><summary><History size={16}/> 执行与操作记录 · 北京时间</summary><div className="at-history">{view.log.map((e,i)=><div className="at-line" key={i}><time>{date(e.at)}</time><b>{e.action}</b><span>{e.name} · {e.id}</span><span className={'badge '+(e.alert?'amber':'gray')}>{e.message}</span></div>)}</div></details>}
 </div>;
}
