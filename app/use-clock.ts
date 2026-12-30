'use client';

import {useEffect,useState} from 'react';

// Read time outside render. Only active time-sensitive panels subscribe.
export function useClock(active=true, interval=1000){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!active)return;
    const tick=()=>setNow(Date.now());
    const initial=setTimeout(tick,0);
    const timer=setInterval(tick,interval);
    document.addEventListener('visibilitychange',tick);
    return ()=>{
      clearTimeout(initial);
      clearInterval(timer);
      document.removeEventListener('visibilitychange',tick);
    };
  },[active,interval]);
  return now;
}

// Refresh only at a retry boundary. A store can have two separate cooldowns.
export function useRetryTime(site?:string|null,promo?:string|null){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    const next=Math.min(...[site,promo].map(value=>Date.parse(value??'')).filter(t=>t>now));
    if(!Number.isFinite(next))return;
    const timer=setTimeout(()=>setNow(Date.now()),Math.min(next-Date.now()+50,2147483647));
    return ()=>clearTimeout(timer);
  },[site,promo,now]);
  return now;
}
