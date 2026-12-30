const interval=30*60*1000;
// Even spacing across the UTC half-hour, with stable jitter shared by tabs.
export function nextSlot(key:string,index:number,now:number){
  const hash=Array.from(key).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
  const offset=index%6*300000+1000+hash%25000;
  const next=Math.floor(now/interval)*interval+offset;
  return next>now?next:next+interval;
}
const subscribers=new Map<symbol,{key:string;run:()=>void;slot?:number}>();
const due=new Map<string,number>();
let timer:ReturnType<typeof setTimeout>|undefined;
function schedule(){
  clearTimeout(timer);
  if(document.hidden||!subscribers.size)return;
  const now=Date.now();
  for(const {key,run,slot} of subscribers.values()){
    if((due.get(key)??0)>now)continue;
    const overdue=now-(due.get(key)??now);
    due.set(key,slot===undefined?now+interval:nextSlot(key,slot,now));
    // Do not fire all missed store timers together when a hidden tab returns.
    if(slot===undefined||overdue<60000)run();
  }
  const next=Math.min(...[...subscribers.values()].map(s=>due.get(s.key)??now+interval));
  timer=setTimeout(schedule,Math.max(1,next-Date.now()));
}
export function everyHalfHour(key:string,run:()=>void,lastSuccess?:string,slot?:number){
  if(localMerge())return ()=>{};
  const token=Symbol(key);
  // Mounting a view is a cache read, never a reason to start a Seller API job.
  const now=Date.now();
  if((due.get(key)??0)<=now)due.set(key,slot===undefined?now+interval:nextSlot(key,slot,now));
  const at=Date.parse(lastSuccess??'');
  if(Number.isFinite(at))due.set(key,Math.max(due.get(key)??0,at+interval));
  if(!subscribers.size)document.addEventListener('visibilitychange',schedule);
  subscribers.set(token,{key,run,slot});schedule();
  return ()=>{subscribers.delete(token);if(!subscribers.size)document.removeEventListener('visibilitychange',schedule);schedule();};
}

import {localMerge} from '../lib/workspace';
