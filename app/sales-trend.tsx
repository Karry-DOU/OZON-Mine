'use client';
import {useEffect,useId,useRef,useState} from 'react';
import './sales-trend.css';

type Point={recentDate:string;comparisonDate:string;recent:number;comparison:number};
type Props={points:Point[];comparisonAvailable:boolean;recentPartial:boolean;comparisonPartial:boolean};
const format=(n:number)=>n.toLocaleString('zh-CN');

export default function SalesTrend({points,comparisonAvailable,recentPartial,comparisonPartial}:Props){
  const [index,setIndex]=useState<number|null>(null);
  const tipId=useId();
  const fillId=useId();
  const plot=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(600);
  useEffect(()=>{
    const element=plot.current;
    if(!element)return;
    const measure=()=>{if(element.clientWidth>0)setWidth(element.clientWidth);};
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);
  const last=points.length-1;
  const active=index===null?null:Math.min(index,last);
  const point=active===null?undefined:points[active];
  const max=Math.max(1,...points.map(p=>Math.max(p.recent,comparisonAvailable?p.comparison:0)));
  const height=width>=420?212:182,top=15,baseline=height-32;
  const left=Math.max(29,format(max).length*8+12),right=Math.max(left+1,width-23);
  const step=(right-left)/Math.max(1,last);
  const x=(i:number)=>left+i*step;
  const y=(value:number)=>baseline-value/max*(baseline-top);
  const line=(period:'recent'|'comparison')=>points.map((p,i)=>x(i)+','+y(p[period])).join(' ');
  const dateLabels=width>=480?[0,Math.round(last/4),Math.round(last/2),Math.round(3*last/4),last]:[0,Math.round(last/2),last];
  return <div className="sales-trend-plot" ref={plot}>
    <svg viewBox={'0 0 '+width+' '+height} height={height} role="group" tabIndex={0} aria-label="每日订单件数趋势，左右方向键切换日期" aria-describedby={point?tipId:undefined}
      onPointerLeave={()=>setIndex(null)} onFocus={()=>setIndex(i=>i??0)} onBlur={()=>setIndex(null)}
      onKeyDown={e=>{
        if(e.key==='Escape'){setIndex(null);return;}
        if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
        e.preventDefault();setIndex(i=>Math.max(0,Math.min(last,(i??0)+(e.key==='ArrowRight'?1:-1))));
      }}>
      {Array.from(new Set([0,Math.round(max/3),Math.round(max*2/3),max])).map(value=><g key={value}><line x1={left} y1={y(value)} x2={right} y2={y(value)} stroke="var(--line)" strokeDasharray={value?'3 5':undefined}/><text x={left-8} y={y(value)+4} textAnchor="end">{format(value)}</text></g>)}
      <defs><linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1"><stop stopColor="var(--chart-recent)" stopOpacity=".24"/><stop offset="1" stopColor="var(--chart-recent)" stopOpacity=".015"/></linearGradient></defs>
      {last>0&&<polygon className="trend-area-fill" points={left+','+baseline+' '+line('recent')+' '+right+','+baseline} fill={'url(#'+fillId+')'}/>}
      <polyline points={line('recent')} fill="none" stroke="var(--chart-recent)" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round"/>
      {comparisonAvailable&&<polyline points={line('comparison')} fill="none" stroke="var(--chart-comparison)" strokeWidth="2" strokeDasharray="6 5"/>}
      {[...new Set(dateLabels)].filter(i=>i>=0&&i<=last).map(i=><text key={i} x={x(i)} y={height-8} textAnchor="middle">{points[i].recentDate.slice(5)}</text>)}
      {point&&active!==null&&<g aria-hidden="true"><line x1={x(active)} x2={x(active)} y1={top} y2={baseline} stroke="var(--muted)" strokeDasharray="3 3"/>
        {comparisonAvailable&&<circle cx={x(active)} cy={y(point.comparison)} r="5" fill="var(--chart-comparison)" stroke="white" strokeWidth="2"/>}
        <circle cx={x(active)} cy={y(point.recent)} r="4" fill="var(--chart-recent)" stroke="white" strokeWidth="2"/></g>}
      {points.map((p,i)=>{
        const start=i===0?0:x(i)-step/2,end=i===last?width:x(i)+step/2;
        return <rect key={p.recentDate} x={start} y={0} width={end-start} height={height} fill="transparent"
          onPointerEnter={()=>setIndex(i)} onPointerMove={()=>setIndex(i)} onPointerDown={()=>setIndex(i)}/>;
      })}
    </svg>
    {point&&<div role="tooltip" id={tipId} className={'sales-trend-tip '+((active??0)<last/2?'tip-right':'tip-left')}>
      <div><span>近期 · {point.recentDate}</span><strong>{format(point.recent)} 件</strong></div>
      <div><span>同期 · {point.comparisonDate}</span><strong>{comparisonAvailable?format(point.comparison)+' 件':'暂无数据'}</strong></div>
      {(recentPartial||comparisonPartial)&&<small>仅汇总已取得的销量</small>}
    </div>}
  </div>;
}
