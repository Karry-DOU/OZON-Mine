// The numeric expiry is also the ownership token for existing report locks.
export async function acquireReportLease(db:D1Database,scope:string,duration:number){
  const key='lock:'+scope,now=Date.now();
  let until=now+duration;
  const result=await db.prepare(`INSERT INTO monitor_state(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
    WHERE CAST(monitor_state.value AS INTEGER) < ?`)
    .bind(key,String(until),new Date(now).toISOString(),now).run();
  if(!result.meta.changes)return null;
  let pending:Promise<void>|undefined;
  async function extend(at:number){
    const next=at+duration;
    const changed=await db.prepare('UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND value=? AND CAST(value AS INTEGER)>=?')
      .bind(String(next),new Date(at).toISOString(),key,String(until),at).run();
    if(!changed.meta.changes)throw new Error('同步任务已交由其他页面接续');
    until=next;
  }
  return {
    key,get value(){return String(until)},
    async renew(){
      const at=Date.now();
      if(until-at>=duration/2)return;
      // Two pages can reach a renewal boundary together. Share the same CAS.
      pending??=extend(at).finally(()=>{pending=undefined});
      await pending;
    },
    release:()=>db.prepare('DELETE FROM monitor_state WHERE key=? AND value=?').bind(key,String(until)).run(),
  };
}
