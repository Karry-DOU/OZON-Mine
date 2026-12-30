'use client';

import {useEffect,useRef,type ReactNode} from 'react';
import type {estimateDemand} from '../lib/replenishment';

type DemandEvidence=Pick<ReturnType<typeof estimateDemand>,'confidence'|'reason'|'corrected'>;

export function RecordConfidence({demand}:{demand?:DemandEvidence}) {
  if(demand?.confidence!=='low'&&demand?.confidence!=='medium')return <p className="notice neutral">暂无可信度评估</p>;
  const low=demand.confidence==='low';
  return <div className={'notice '+(low?'amber-notice':'neutral')}>
    <span><b>{low?'低可信度':'中等可信度'}{demand.corrected?' · 已修正':''}</b><br/>{demand.reason||'暂无计算依据'}</span>
  </div>;
}

export function StockRecordDialog({onClose,children}:{onClose:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className="modal detail-modal fee-dialog" aria-label="货号补货详情"
    onCancel={event=>{event.preventDefault();onClose();}}
    onClick={event=>{
      if(event.target!==event.currentTarget)return;
      const box=event.currentTarget.getBoundingClientRect();
      if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)onClose();
    }}>{children}</dialog>;
}
