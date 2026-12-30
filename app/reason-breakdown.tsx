'use client';

import {useMemo,useState,type ReactNode} from 'react';
import {ChevronDown,X} from 'lucide-react';
import {reasonShares} from '../lib/reason-summary';

const colors=['#2864d9','#16a39a','#8a68d4','#e18a36','#da5679','#5793cc','#7483a3'];
const colorAt=(i:number)=>colors[i]??'hsl('+Math.round(i*137.5%360)+' 56% 52%)';
const percent=(n:number)=>n<.001?'<0.1%':(100*n).toFixed(1)+'%';

type Props={
  title:string;labels:string[];weights?:(number|null)[];unit:string;caption:string;tools?:ReactNode;
  selection:string;onSelect:(label:string)=>void;highlightSelection?:boolean;
};

export function ReasonBreakdown({title,labels,weights,unit,caption,tools,selection,onSelect,highlightSelection}:Props){
  const [expanded,setExpanded]=useState(false);
  const {items,total}=useMemo(()=>reasonShares(labels,weights),[labels,weights]);
  const selectedIndex=items.findIndex(item=>item.label===selection);
  const selected=highlightSelection?items[selectedIndex]:undefined;
  const missingCount=highlightSelection&&selection&&!selected;
  const count=selected?.count??total;
  const ranked=items.map((item,i)=>({...item,color:colorAt(i)}));
  const visible=expanded?ranked:selectedIndex>=5?[...ranked.slice(0,4),ranked[selectedIndex]]:ranked.slice(0,5);
  const stops:string[]=[];
  let pos=0;
  for(const [i,item] of ranked.entries()){
    const edge=i===items.length-1?100:pos+item.share*100;
    const color=selected&&i!==selectedIndex?'color-mix(in srgb, '+item.color+' 25%, transparent)':item.color;
    stops.push(color+' '+pos+'% '+edge+'%');
    pos=edge;
  }
  return <section className="breakdown" aria-label={title}>
    <div className="breakdown-head">
      <h3>{title}</h3>
      {tools}
      {selection&&<button className="clear-reason" title={'清除筛选 · '+selection} onClick={()=>onSelect('')}>
        <span>清除筛选 · {selection}</span><X size={15}/>
      </button>}
    </div>
    {total>0?<div className="breakdown-content">
      <div className="breakdown-ring" style={{backgroundImage:'conic-gradient('+stops.join(',')+')'}}>
        <div role="status" aria-atomic="true">
          <b className={count>=100000?'large-count':undefined}>{missingCount?'—':count.toLocaleString()}{selected&&unit}</b>
          <span>{missingCount?'无有效件数':selected?percent(selected.share):unit}</span>
        </div>
      </div>
      <div className="breakdown-list">
        <div className="breakdown-rows">
          {visible.map(({label,count,share,color})=>
            <button key={label} className="breakdown-row" aria-pressed={selection===label}
              onClick={()=>onSelect(selection===label?'':label)} title={'筛选 · '+label}>
              <span style={{background:color}}/>
              <span>{label}</span>
              <span className="reason-track" aria-hidden><i style={{background:color,width:share*100+'%'}}/></span>
              <span>{count.toLocaleString()}{unit}</span><b>{percent(share)}</b>
            </button>)}
        </div>
        {items.length>5&&<button className="more-reasons" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          {expanded?'收起':'全部 '+items.length+' 项原因'}<ChevronDown size={16}/></button>}
      </div>
    </div>:<p>{weights&&labels.length?'当前范围没有有效件数，可切换到按记录条数。':'当前筛选下暂无'+(title.startsWith('退货')?'退货记录':'异常订单')}</p>}
    {total>0&&<p>{caption} · 点击原因筛选明细</p>}
  </section>;
}

export type ReturnBreakdownProps={
  records:{reason:string;quantity:number|null}[];
  selection:string;
  onSelect:(reason:string)=>void;
  partial?:boolean;
};

export function ReturnBreakdown({records,selection,onSelect,partial}:ReturnBreakdownProps){
  const [pieces,setPieces]=useState(true);
  const labels=useMemo(()=>records.map(record=>record.reason),[records]);
  const weights=useMemo(()=>records.map(record=>record.quantity),[records]);
  const omitted=pieces&&weights.some(n=>n==null||!Number.isSafeInteger(n)||n<=0);
  return <ReasonBreakdown title="退货原因占比" labels={labels} weights={pieces?weights:undefined}
    unit={pieces?'件':'条'} selection={selection} onSelect={onSelect} highlightSelection
    caption={(partial?'仅含已读取记录 · ':'')+(selection?'占比按全部原因计算':'含未提供原因的记录')+(omitted?' · 未计入缺失或无效件数':'')}
    tools={<div className="breakdown-switch" role="group" aria-label="退货统计口径">
      <button type="button" aria-pressed={pieces} onClick={()=>setPieces(true)}>按件数</button>
      <button type="button" aria-pressed={!pieces} onClick={()=>setPieces(false)}>按记录条数</button>
    </div>}/>;
}
