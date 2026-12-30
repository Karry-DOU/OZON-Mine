'use client';
import {useLayoutEffect,useRef,useState} from 'react';

export function MergeTabs({label,items,active,onSelect}:{label:string;items:string[][];active:string;onSelect:(id:string)=>void}) {
  const wrapRef=useRef<HTMLDivElement>(null);
  const [pill,setPill]=useState<{x:number;y:number;w:number;h:number}|null>(null);
  useLayoutEffect(()=>{
    const wrap=wrapRef.current;
    if(!wrap)return;
    const sync=()=>{
      const btn=wrap.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if(!btn){setPill(null);return;}
      const x=btn.offsetLeft,y=btn.offsetTop,w=btn.offsetWidth,h=btn.offsetHeight;
      setPill(p=>p&&p.x===x&&p.y===y&&p.w===w&&p.h===h?p:{x,y,w,h});
    };
    sync();
    if(typeof ResizeObserver==='undefined')return;
    const ro=new ResizeObserver(sync);
    ro.observe(wrap);
    wrap.querySelectorAll("button").forEach(button=>ro.observe(button));
    return ()=>ro.disconnect();
  },[active,items]);
  return <div ref={wrapRef} className="merge-tabs" role="group" aria-label={label}>
    {pill&&<span className="merge-tab-pill" aria-hidden="true" style={{transform:`translate3d(${pill.x}px,${pill.y}px,0)`,width:pill.w,height:pill.h}}/>}
    {items.map(([id,title])=><button type="button" key={id} aria-pressed={active===id} onClick={()=>onSelect(id)}>{title}</button>)}
  </div>;
}
