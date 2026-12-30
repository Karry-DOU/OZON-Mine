'use client';

import {useMemo,useState,type ReactNode} from 'react';
import {ChevronDown,X} from 'lucide-react';
import {reasonShares} from '../lib/reason-summary';

const colors=['#2864d9','#16a39a','#8a68d4','#e18a36','#da5679','#5793cc','#7483a3'];
const percent=(n:number)=>n<.0005?'<0.1%':(100*n).toFixed(1)+'%';

type Props={
  title:string;labels:string[];unit:string;caption:string;tools?:ReactNode;
  selection:string;onSelect:(label:string)=>void;
};

export function ReasonBreakdown({title,labels,unit,caption,tools,selection,onSelect}:Props){
  const [expanded,setExpanded]=useState(false);
  const {items,total}=useMemo(()=>reasonShares(labels),[labels]);
  const stops:string[]=[];
  let pos=0;
  for(const [i,item] of items.entries()){
    const edge=i===items.length-1?100:pos+item.share*100;
    stops.push(colors[i%colors.length]+' '+pos+'% '+edge+'%');
    pos=edge;
  }
  return <section className="breakdown" aria-label={title}>
    <div className="breakdown-head">
      <h3>{title}</h3>
      {tools}
      {selection&&<button className="clear-reason" onClick={()=>onSelect('')}>清除筛选 · {selection}<X size={15}/></button>}
    </div>
    {total>0?<div className="breakdown-content">
      <div className="breakdown-ring" style={{backgroundImage:'conic-gradient('+stops.join(',')+')'}} aria-hidden>
        <div><b>{total.toLocaleString()}</b><span>{unit}</span></div>
      </div>
      <div className="breakdown-list">
        {(expanded?items:items.slice(0,5)).map(({label,count,share},i)=>
          <button key={label} className="breakdown-row" aria-pressed={selection===label}
            onClick={()=>onSelect(selection===label?'':label)} title={'筛选 · '+label}>
            <span style={{background:colors[i%colors.length]}}/>
            <span>{label}</span>
            <span className="reason-track" aria-hidden><i style={{background:colors[i%colors.length],width:share*100+'%'}}/></span>
            <span>{count.toLocaleString()}{unit}</span><b>{percent(share)}</b>
          </button>)}
        {items.length>5&&<button className="more-reasons" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          {expanded?'收起':'全部 '+items.length+' 项原因'}<ChevronDown size={16}/></button>}
      </div>
    </div>:<p>当前筛选下暂无{title.startsWith('退货')?'退货记录':'异常订单'}</p>}
    {total>0&&<p>{caption} · 点击原因筛选明细</p>}
  </section>;
}
