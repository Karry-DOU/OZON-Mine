'use client';
import {PanelSkeleton} from './table-skeleton';
import {useEffect,useState,useRef} from 'react';
import {RefreshCw} from 'lucide-react';
import {shiftDay} from '../lib/replenishment';
import {MergeTabs} from './merge-tabs';
import './daily-sales.css';

type Line={offer:string;sku:string;date:string;quantity:number};
type Shop={id:string;name:string;configured:boolean;recent?:string;today?:string;rows:Line[]};
type Data={shops:Shop[];first:string;today:string;canSync:boolean};
const endpoint='/api/ledger-sync?daily=1';
const stamp=(iso:string)=>new Date(iso).toLocaleString('zh-CN',{timeZone:'Europe/Moscow',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
export function DailySales({shop,matches,onRefresh}:{shop:string;matches:(row:Line&{store:string})=>boolean;onRefresh:()=>void}){
  const [data,setData]=useState<Data>(),[progress,setProgress]=useState(''),[errors,setErrors]=useState<string[]>([]);
  const [days,setDays]=useState(14),[picked,pick]=useState('');
  const run=useRef<()=>void>(()=>{});
  const latest=useRef(onRefresh);
  useEffect(()=>{latest.current=onRefresh});
  useEffect(()=>{
    const ac=new AbortController(),signal=ac.signal;
    let busy=false;
    async function read(){
      const r=await fetch(endpoint,{signal,cache:'no-store'});
      if(!r.ok)throw Error('读取销量失败，请刷新重试');
      const value:Data=await r.json();
      if(!signal.aborted){setData(value);pick(old=>old<value.first||old>value.today?'':old)}
      return value;
    }
    async function refresh(manual=false){
      if(busy||signal.aborted||(!manual&&document.hidden))return;
      busy=true;
      const issues:string[]=[];
      try{
        const value=await read();
        if(!value.canSync)return;
        const shops=value.shops.filter(s=>s.configured&&(!shop||s.name===shop));
        let updated=false;
        for(const part of ['today','recent'] as const){
          let changed=false;
          for(const s of shops){
            if(signal.aborted)return;
            if(!manual&&s[part]&&Date.now()-Date.parse(s[part])<(part==='today'?30:120)*60000)continue;
            const label=s.name+' · '+(part==='today'?'今日':'近期');
            setProgress(label);
            try{
              const response=await fetch(endpoint,{method:'POST',signal:AbortSignal.any([signal,AbortSignal.timeout(180000)]),
                headers:{'Content-Type':'application/json','X-Sync-Action':'ozon'},
                body:JSON.stringify({kind:'daily',id:s.id,part,manual})});
              const result=await response.json() as {ok?:boolean;cached?:boolean;error?:string;busy?:boolean;cooldown?:boolean};
              if(!response.ok||!(result.ok||result.cached))throw Error(result.error||(result.busy?'正在同步，请稍后重试':result.cooldown?'接口限流':'读取失败'));
              changed=true;
              if(part==='recent'&&result.ok)updated=true;
            }catch(e){issues.push(label+' · '+(e instanceof Error?e.message:'读取失败'))}
          }
          if(changed&&!signal.aborted)await read();
        }
        if(updated&&!signal.aborted)latest.current();
      }catch(e){issues.push(e instanceof Error?e.message:'读取失败')}
      finally{busy=false;if(!signal.aborted){setProgress('');setErrors(issues)}}
    }
    run.current=()=>void refresh(true);
    const auto=()=>void refresh();
    auto();
    // Check the date boundary even when the half-hour interval straddles midnight.
    const timer=setInterval(auto,30*60000);
    let midnight:ReturnType<typeof setTimeout>;
    const schedule=()=>{
      const ms=86400000-(Date.now()+3*3600000)%86400000;
      midnight=setTimeout(()=>{auto();schedule()},ms+2000);
    };
    schedule();
    document.addEventListener('visibilitychange',auto);
    return ()=>{ac.abort();clearInterval(timer);clearTimeout(midnight);document.removeEventListener('visibilitychange',auto)};
  },[shop]);
  const shops=data?.shops.filter(s=>!shop||s.name===shop)??[];
  const totals=new Map<string,number>();
  for(const s of shops)for(const row of s.rows){
    if(matches({...row,store:s.name}))totals.set(row.date,(totals.get(row.date)??0)+row.quantity);
  }
  const options=[7,14,28].filter(n=>!data||shiftDay(data.today,1-n)>=data.first);
  const span=Math.min(days,options.at(-1)??7);
  const points=[];
  if(data)for(let i=span-1;i>=0;i--){
    const date=shiftDay(data.today,-i);
    if(date<data.first)continue;
    const sources=shops.filter(s=>i?s.recent:s.today).length;
    points.push({date,sources,units:sources?totals.get(date)??0:null});
  }
  const max=Math.max(1,...points.map(p=>p.units??0));
  const point=points.find(p=>p.date===picked)??points.at(-1);
  const text=(p:typeof point)=>p?.units==null?'未读取':p.units+' 件'+(p.sources<shops.length?'（'+p.sources+'/'+shops.length+' 店）':'');
  const missing=shops.filter(s=>!s.today||!s.recent).map(s=>s.name+' · '+(!s.configured?'未配置 Seller API':!s.today&&!s.recent?'待同步':!s.today?'缺今日销量':'缺近期销量'));
  const times=shops.flatMap(s=>s.today?[s.today]:[]).sort();
  return <section className="daily-sales" aria-label="每日销量">
    <header><h2>每日销量</h2><span>今日 {text(points.at(-1))}　昨天 {text(points.at(-2))}</span>
      <MergeTabs label="销量天数" items={(options.length?options:[7]).map(n=>[String(n),'近 '+n+' 天'])}
        active={String(span)} onSelect={value=>{setDays(Number(value));pick('')}}/>
      {(!data||data.canSync)&&<button className="button primary" disabled={!!progress} onClick={()=>run.current()}><RefreshCw size={15}/>{progress||'同步每日销量'}</button>}
    </header>
    <div className="daily-caption"><span>Ozon Seller API · FBO 下单件数，剔除取消 · 莫斯科时间{times.length?' · 今日数据截至 '+stamp(times[0]):''}</span>
      {point&&<b aria-live="polite">{point.date}　{text(point)}</b>}</div>
    {points.some(p=>p.sources>0)?<div className="daily-bars">{points.map((p,i)=>
      <button key={p.date} type="button" aria-label={p.date+' '+text(p)} title={p.date+' '+text(p)}
        aria-pressed={point===p} onClick={()=>pick(p.date)} onMouseEnter={()=>pick(p.date)} onFocus={()=>pick(p.date)}>
        <span>{p.units??'—'}</span><i style={{height:p.units?Math.max(3,88*p.units/max):0}}/>
        <small>{points.length<16||i%4===0||i===points.length-1?p.date.slice(5).replace('-','/'):' '}</small>
      </button>)}</div>:
      (!data&&!errors.length||shops.length>0&&progress)?<PanelSkeleton lines={4} label="正在读取销量"/>:
      data&&<p role="status">{!shops.length?'当前范围内没有启用的店铺':data.canSync?'暂无销量记录，可点击同步每日销量':'等待管理员同步销量'}</p>}
    {!!missing.length&&<p>{missing.join('，')}</p>}
    {!!errors.length&&<p role="alert">未能更新，保留已读取的数据 · {errors.join('，')}</p>}
  </section>
}
