import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

export async function runClock({SITES_URL,LEDGER_CLOCK_TOKEN,SITES_API_TOKEN,LEDGER_CLOCK_STATUS_ONLY},send=fetch,now=Date.now,pause=sleep){
 if(!SITES_URL||!LEDGER_CLOCK_TOKEN)return '未配置后台同步，跳过';
 const url=new URL(SITES_URL);
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')
  throw Error('需要 HTTPS 站点根地址');
 if(SITES_API_TOKEN&&(!url.hostname.endsWith('.chatgpt.site')||url.port))
  throw Error('私有站点令牌只能用于 Sites 官方地址');
 const headers={'content-type':'application/json',authorization:'Bearer '+LEDGER_CLOCK_TOKEN};
 if(SITES_API_TOKEN)headers['OAI-Sites-Authorization']='Bearer '+SITES_API_TOKEN;
 const endpoint=new URL('/api/ledger-clock',url);
 const deadline=now()+600000;
 const wait=()=>pause(Math.max(0,Math.min(4000,deadline-now())));
 let action=LEDGER_CLOCK_STATUS_ONLY==='true'?'status':'ensure',retries=0;
 while(now()<deadline){
  let data;
  try{
   const res=await send(endpoint,{method:'POST',redirect:'manual',
    headers,
    signal:AbortSignal.timeout(Math.max(1,Math.min(95000,deadline-now()))),
    body:JSON.stringify({action})});
   if(!res.ok&&res.status!==408&&res.status!==429&&res.status<500)
    throw new PermanentFailure();
   if(!res.ok)throw Error('暂时不可用');
   data=await res.json();
   if(typeof data?.running!=='boolean')throw new PermanentFailure();
  }catch(e){
   if(now()>=deadline)break;
   if(e instanceof PermanentFailure||++retries>3)throw Error('后台同步请求失败');
   await wait();
   continue;
  }
  retries=0;
  if(action==='status'){
   if(typeof data.autoEnabled!=='boolean')throw Error('状态响应无效');
   return data.autoEnabled?'鉴权成功，自动同步开关已开启':'鉴权成功，自动同步已暂停';
  }
  if(!data.running){
   if(data.job?.failed)throw Error('任务未发布');
   return data.skipped==='disabled'?'自动同步已暂停':'同步结束';
  }
  action='tick';
  if(data.busy||data.waitMs>0)await wait();
 }
 return '达到运行时限，留待下一轮接续';
}
class PermanentFailure extends Error {}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(await runClock(process.env))}
 catch{console.error('后台同步失败，请在数据中心检查任务及密钥');process.exitCode=1}
}
