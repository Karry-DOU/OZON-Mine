export type SyncResult={
  pending:boolean;reused?:boolean;rateLimited?:boolean;error?:string;nextCheckAt?:string;retryAt?:string;
};
type Start=(body:{action:'sync';source:'manual'|'poll';force:boolean;continuation:boolean})=>Promise<SyncResult>;

function waitForCheck(ms:number,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);
    function cancel(){clearTimeout(timer);reject(signal.reason);}
    signal.addEventListener('abort',cancel,{once:true});
  });
}

// A tab waiting behind another tab continues its report. Only the original manual click can force a new one.
export async function runPriceSync(id:string,manual:boolean,signal:AbortSignal,start:Start,
  locks:Pick<LockManager,'request'>|undefined,wait=waitForCheck){
  let started=false;
  async function follow(joined:boolean){
    started=true;
    let continuation=joined;
    const until=Date.now()+5*60000;
    for(;;){
      signal.throwIfAborted();
      const result=await start({action:'sync',source:manual?'manual':'poll',force:manual&&!continuation,continuation});
      if(!result.pending||result.rateLimited||result.error)return result;
      const next=Date.parse(result.nextCheckAt??'');
      const delay=Number.isFinite(next)?Math.max(1000,next-Date.now()):15000;
      if(Date.now()+delay>until)return result;
      await wait(delay,signal);
      continuation=true;
    }
  }
  if(!locks)return follow(false);
  const name='kroom:price-sync:'+id;
  try{
    const result=await locks.request(name,{ifAvailable:true},lock=>lock?follow(false):null);
    return result??await locks.request(name,{signal},()=>follow(true));
  }catch(error){
    // Embedded browsers can expose the API but deny lock access. The server still coordinates these tabs.
    if(!started&&error instanceof DOMException&&['SecurityError','NotSupportedError'].includes(error.name))return follow(false);
    throw error;
  }
}
