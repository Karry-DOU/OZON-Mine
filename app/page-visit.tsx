'use client';

import {useEffect,useRef} from 'react';
import {isVisitModule} from '../lib/visit-log';

export function PageVisit({module}:{module:string|null}){
  const last=useRef<string|null>(null);
  useEffect(()=>{
    if(!module||!isVisitModule(module))return;
    function visible(){
      if(document.visibilityState!=='visible'||last.current===module)return;
      last.current=module;
      const eventId=crypto.randomUUID();
      void fetch('/api/page-visits',{
        method:'POST',credentials:'same-origin',keepalive:true,cache:'no-store',referrerPolicy:'origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({eventId,module})
      }).then(response=>{
        if(!response.ok)throw Error('访问记录提交失败 '+response.status);
        if(module==='access-records')window.dispatchEvent(new Event('kroom:access-log-visited'));
      }).catch(error=>{
        // Non-blocking telemetry must survive navigation without interrupting work.
        console.warn('访问记录未送达',error);
      });
    }
    function restore(event:PageTransitionEvent){if(event.persisted){last.current=null;visible();}}
    visible();
    document.addEventListener('visibilitychange',visible);
    window.addEventListener('pageshow',restore);
    return ()=>{
      document.removeEventListener('visibilitychange',visible);
      window.removeEventListener('pageshow',restore);
    };
  },[module]);
  return null;
}
