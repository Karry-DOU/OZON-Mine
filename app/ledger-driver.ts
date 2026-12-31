type DriverJob={running:boolean;retries?:number;retryAt?:number};
export type DriverNotice={ticket?:string;message:string};

// One timer and at most one active advance per tab, including when a hidden tab wakes.
export function watchLedger(poll:()=>Promise<boolean>,current:()=>DriverJob|undefined,
 notify:(message:string)=>void,tab:Pick<Document,'visibilityState'|'addEventListener'|'removeEventListener'>=document){
 let stopped=false,pending=false,errors=0,timer:ReturnType<typeof setTimeout>|undefined;
 async function tick(){
  if(stopped||pending)return;
  clearTimeout(timer);
  pending=true;
  let busy=false;
  try{
   busy=await poll();
   if(stopped)return;
   errors=0;
   notify(busy?'等待上一分片释放':'');
  }catch(error){
   if(stopped)return;
   errors++;
   const timeout=error instanceof Error&&['TimeoutError','AbortError'].includes(error.name);
   notify(timeout?'连接超时，正在自动重连':'连接中断，正在自动重连');
  }finally{
   pending=false;
  }
  const job=current();
  const delay=errors?Math.min(10000,1500*2**Math.min(3,errors-1)):
   !job?.running?60000:busy?2000:job.retries?Math.max(2500,Math.min(60000,(job.retryAt??0)-Date.now())):850;
  timer=setTimeout(tick,delay);
 }
 function wake(){
  if(tab.visibilityState==='visible'&&current()?.running)void tick();
 }
 tab.addEventListener('visibilitychange',wake);
 void tick();
 return ()=>{stopped=true;clearTimeout(timer);tab.removeEventListener('visibilitychange',wake)};
}
