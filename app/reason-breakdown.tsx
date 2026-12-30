'use client';

import {useId,useLayoutEffect,useMemo,useRef,useState,type FocusEvent,type PointerEvent,type ReactNode} from 'react';
import {ChevronDown,X} from 'lucide-react';
import {reasonShares} from '../lib/reason-summary';

const colors=['#2864d9','#16a39a','#8a68d4','#e18a36','#da5679','#5793cc','#7483a3'];
const returnColors=['#527ec4','#289f89','#ee9b41','#926ac8','#df6874','#89a73f','#3da9cd','#c869a1','#718295'];
const colorAt=(i:number)=>colors[i]??'hsl('+Math.round(i*137.5%360)+' 56% 52%)';
const percent=(n:number)=>n<.001?'<0.1%':(100*n).toFixed(1)+'%';

type Props={
  title:string;labels:string[];weights?:(number|null)[];unit:string;caption:string;tools?:ReactNode;
  selection:string;onSelect:(label:string)=>void;highlightSelection?:boolean;
};

export function ReasonBreakdown({title,labels,weights,unit,caption,tools,selection,onSelect,highlightSelection}:Props){
  const [expanded,setExpanded]=useState(false);
  const {items,total}=useMemo(()=>reasonShares(labels,weights),[labels,weights]);
  const gradientId=useId();
  const listRef=useRef<HTMLDivElement>(null);
  const [hovered,setHovered]=useState<string|null>(null);
  const [focused,setFocused]=useState<string|null>(null);
  const ranked=useMemo(()=>{
    const segments=[];
    let offset=0;
    for(const [i,item] of items.entries()){
      const start=offset;
      offset=i===items.length-1?100:offset+item.share*100;
      const color=highlightSelection?returnColors[i]??colorAt(i):colorAt(i);
      segments.push({...item,color,start,size:offset-start});
    }
    return segments;
  },[items,highlightSelection]);
  const selected=ranked.find(item=>item.label===selection);
  const preview=ranked.find(item=>item.label===(hovered??focused));
  const current=preview??selected;
  const missingCount=selection&&!current;
  const count=current?.count??total;
  // Keep both highlights visible when the fifth row and a later arc are active together.
  const pinned=ranked.slice(4).filter(item=>item===selected||item===preview);
  const visible=expanded?ranked:[...ranked.slice(0,5-pinned.length),...pinned];
  const previewLabel=preview?.label;
  useLayoutEffect(()=>{
    if(!previewLabel)return;
    const list=listRef.current;
    const row=list?.querySelector('[data-hovered="true"]');
    if(!list||!row||list.scrollHeight<=list.clientHeight)return;
    // Only move the legend. Scrolling the viewport would move the arc under the pointer.
    const bounds=list.getBoundingClientRect(),target=row.getBoundingClientRect();
    if(target.top<bounds.top)list.scrollBy({top:target.top-bounds.top});
    else if(target.bottom>bounds.bottom)list.scrollBy({top:target.bottom-bounds.bottom});
  },[previewLabel,expanded]);

  function toggle(label:string){
    setHovered(null);
    setFocused(null);
    onSelect(selection===label?'':label);
  }
  function interaction(label:string){
    return {
      'aria-pressed':selection===label,
      'data-hovered':previewLabel===label,
      onClick:()=>toggle(label),
      onPointerEnter:(event:PointerEvent)=>{
        if(event.pointerType!=='touch')setHovered(label);
      },
      onPointerLeave:()=>setHovered(null),
      onPointerCancel:()=>setHovered(null),
      onFocus:(event:FocusEvent)=>{
        if(event.currentTarget.matches(':focus-visible')){
          setHovered(null);
          setFocused(label);
        }
      },
      onBlur:()=>setFocused(null)
    };
  }
  return <section className="breakdown" aria-label={title}>
    <div className="breakdown-head">
      <h3>{title}</h3>
      {tools}
      {selection&&<button className="clear-reason" title={'清除筛选 · '+selection} onClick={()=>toggle('')}>
        <span>清除筛选 · {selection}</span><X size={15}/>
      </button>}
    </div>
    {total>0?<div className="breakdown-content">
      <div className="breakdown-ring">
        <svg viewBox="0 0 180 180" aria-hidden={!highlightSelection}
          data-selected={!!selected&&!!highlightSelection}>
          <defs>{ranked.map(({color,label},i)=>
            <linearGradient key={label} id={gradientId+'-'+i} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor={color}/><stop offset="1" stopColor={color} stopOpacity={0.79}/>
            </linearGradient>)}</defs>
          {ranked.map(({label,count,share,start,size},i)=>
            <circle key={label} cx="90" cy="90" r="73" fill="none" pathLength="100"
              stroke={'url(#'+gradientId+'-'+i+')'} strokeWidth="25" transform="rotate(-90 90 90)"
              strokeDasharray={size+' '+(100-size)} strokeDashoffset={-start}
              {...(highlightSelection?{
                ...interaction(label),role:'button',tabIndex:0,
                'aria-label':label+' · '+count.toLocaleString()+unit+' · '+percent(share),
                onKeyDown:(event:React.KeyboardEvent<SVGCircleElement>)=>{
                  if(event.key==='Enter'||event.key===' '){
                    event.preventDefault();
                    if(!event.repeat)toggle(label);
                  }
                }
              }:{})}/>)}
        </svg>
        <div role="status" aria-atomic="true">
          {highlightSelection?<div className="reason-reading" key={current?.label??'total'}>
            <span title={current?.label??selection}>{current?.label||(missingCount?selection:'合计')}</span>
            <strong className={count>=100000?'large-count':undefined}>
              {missingCount?'无有效件数':count.toLocaleString()+' '+unit}
            </strong>
            {current&&<b>{percent(current.share)}</b>}
          </div>:<><b>{total.toLocaleString()}</b><span>{unit}</span></>}
        </div>
      </div>
      <div className="breakdown-list">
        <div className="breakdown-rows" ref={listRef}>
          {visible.map(({label,count,share,color})=>
            <button key={label} className="breakdown-row" type="button" title={'筛选 · '+label}
              {...(highlightSelection?interaction(label):{'aria-pressed':selection===label,onClick:()=>toggle(label)})}>
              <span style={{background:color}} aria-hidden/>
              <span>{label}</span>
              {!highlightSelection&&<span className="reason-track" aria-hidden><i style={{background:color,width:share*100+'%'}}/></span>}
              <span>{count.toLocaleString()}{unit}</span><b>{percent(share)}</b>
            </button>)}
        </div>
        {items.length>5&&<button className="more-reasons" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          {expanded?'收起':highlightSelection?'展开全部（'+items.length+' 项）':'全部 '+items.length+' 项原因'}<ChevronDown size={16}/></button>}
      </div>
    </div>:<p>{weights&&labels.length?'当前范围没有有效件数，可切换到按记录条数。':'当前筛选下暂无'+(title.startsWith('退货')?'退货记录':'异常订单')}</p>}
    {total>0&&<p>{caption} · {highlightSelection?'点击圆弧或原因筛选明细':'点击原因筛选明细'}</p>}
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
