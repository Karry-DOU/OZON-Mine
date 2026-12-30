export function wasCancelled(error:unknown){
  return typeof error==='object'&&error!==null&&'name' in error&&error.name==='AbortError';
}

// Check again after decoding: a cached response may finish after cancellation.
export function latestRead(){
  let controller:AbortController|undefined;
  function cancel(){controller?.abort();controller=undefined}
  async function run<T>(read:(signal:AbortSignal)=>Promise<T>):Promise<T>{
    cancel();
    const next=new AbortController();
    controller=next;
    try{
      const value=await read(next.signal);
      next.signal.throwIfAborted();
      return value;
    }finally{if(controller===next)controller=undefined}
  }
  return {run,cancel};
}
