'use client';

import {useEffect,useState,type ComponentProps,type ReactNode} from 'react';
import {RefreshCw} from 'lucide-react';

type Props=ComponentProps<'button'>&{
  running:boolean;
  success:boolean;
  busyLabel?:ReactNode;
  progress?:number;
};

// No timer drives the job or polls its status. Only a confirmed completion
// may fill the last part, and the brief fade never blocks another click.
export function SyncButton({running,success,busyLabel,progress,children,className='',disabled,...rest}:Props){
  const [shown,setShown]=useState(false);
  const [waitingStep,setWaitingStep]=useState(0);
  const known=progress!=null&&Number.isFinite(progress);
  // Without motion, show a handful of discrete activity cues instead of
  // jumping to the end of a CSS transition. These never issue requests.
  useEffect(()=>{
    if(!running||known||!window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const timers=[1200,3500,8500,18000,35000].map((ms,i)=>setTimeout(()=>setWaitingStep(i+1),ms));
    return ()=>{timers.forEach(clearTimeout);setWaitingStep(0);};
  },[running,known]);
  useEffect(()=>{
    if(running){setShown(true);return;}
    if(!shown)return;
    if(!success){setShown(false);return;}
    const timer=setTimeout(()=>setShown(false),720);
    return ()=>clearTimeout(timer);
  },[running,success,shown]);
  const phase=running?(known?'steps':'waiting'):shown&&success?'done':'idle';
  const fraction=phase==='done'?1:phase==='idle'?0:known?Math.min(.98,Math.max(0,progress)):.89;
  return <button {...rest} className={className+' sync-button'} disabled={disabled||running}
    aria-busy={running} aria-description={running&&known?'已处理 '+Math.floor(fraction*100)+'%':undefined}
    data-sync={phase}>
    <span className="sync-glass" aria-hidden="true">
      <span className="sync-water" data-wait={waitingStep} style={{transform:'translate3d('+((fraction-1)*100)+'%,0,0)'}}>
        <span className="sync-glint"/>
      </span>
    </span>
    <span className="sync-caption" aria-hidden={running}>{children}</span>
    {running&&<span className="sync-label">
      <span className="sync-rotor" aria-hidden="true"><RefreshCw size={16} strokeWidth={2.15}/></span>
      {busyLabel??'同步中'}
    </span>}
  </button>;
}
