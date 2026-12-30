import {env} from 'cloudflare:workers';
import {compareState,readState,reply,getStores,stateRange} from './server';
import {withShopKey,shopName} from './shop-vault';
import {live} from './live-ozon';
type JobRequest={kind:string;start:string;end:string};
type JobUpdate={op:string;ticket:string;name:string;store:string;tag:string;path:string;payload:unknown;ads:boolean;percent:number;message:string;done:boolean;failed:boolean};
const queue='report-job:v2';
export const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const valid=(v:string)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
export const job=()=>readState<JobRequest & {running:boolean;ticket:string;at:number;message:string;percent:number}>(queue);
export async function enqueue(b:JobRequest){
 if(!(env as typeof env & {SYNC_VERIFY_KEY?:string}).SYNC_VERIFY_KEY)return reply({error:'按日期同步需要连接本机报表服务，当前账本未更改。'},503);
 const prev=await job();
 if(prev?.running)return reply({error:'已有同步任务正在处理'},409);
 const {start,end,kind}=b;
 if(!['seller','ads','all','stock'].includes(kind)||kind!=='stock'&&(!valid(start)||!valid(end)||start>end||end>today()))return reply({error:'请核对覆盖日期'},400);
 const next={ticket:crypto.randomUUID().replaceAll('-',''),kind,start:kind==='stock'?today():start,end:kind==='stock'?today():end,running:true,message:'等待本机报表服务',percent:0,at:Date.now()};
 return await compareState(queue,next,prev)?reply({ok:true,job:next}):reply({error:'已有任务提交'},409)
}
const allowed=new Set(['/v1/report/postings/create','/v1/report/info','/v1/finance/accrual/types','/v1/finance/accrual/by-day','/v1/returns/list']);
const tokens=new Map<string,{value:string;until:number}>();
async function relay(b:JobUpdate){
 const {name,path,payload,ads}=b;
 if(typeof path!=='string'||!(ads?/^(campaign|statistics\/(json|[a-zA-Z0-9_-]+|report\?UUID=[\w%-]+|(?:daily|expense)\/json\?dateFrom=[\d-]+&dateTo=[\d-]+|all_sku_promo\/orders\/generate\/json\?[\w%=.&:+-]+))$/.test(path):allowed.has(path)))return reply({ok:false},403);
 return withShopKey(name,ads?'performance':'seller',async(client,secret)=>{
   const headers:Record<string,string>={'Content-Type':'application/json','Accept':'application/json'};
   const root=ads?'https://api-performance.ozon.ru/api/client/':'https://api-seller.ozon.ru';
   const tag=ads?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([client,secret]))))).join('-'):'';
   if(ads){
     let auth=tokens.get(tag);
     if(!auth||auth.until<=Date.now()){
       const r=await fetch(root+'token',{method:'POST',headers,redirect:'manual',body:JSON.stringify({client_id:client,client_secret:secret,grant_type:'client_credentials'})});
       if(!r.ok)return {status:r.status};
       const token=await r.json() as {access_token?:string;expires_in?:number};
       if(!token.access_token)return {status:401};
       auth={value:token.access_token,until:Date.now()+Math.max(1,Number(token.expires_in||1800)-60)*1000};
       tokens.set(tag,auth);
     }
     headers.Authorization='Bearer '+auth.value;
   }else{headers['Client-Id']=client;headers['Api-Key']=secret}
   const r=await fetch(root+path,{method:payload==null?'GET':'POST',headers,body:payload==null?undefined:JSON.stringify(payload),redirect:'manual',signal:AbortSignal.timeout(40000)});
   if(r.status===401&&ads)tokens.delete(tag);
   return r.ok?{status:200,data:await r.json()}:{status:r.status,retry:r.headers.get('Retry-After')};
 }).then(result=>reply({ok:true,...result})).catch(()=>reply({ok:true,status:502}));
}
export async function signed(b:JobUpdate){
 const j=await job();
 if(b.op==='job-poll')return reply({ok:true,job:j,refresh:await (await import('./sites-reports')).pendingSync()});

 if(b.op==='job-catalog-summary'){
   const stores=await getStores();
   const {readCategoryData}=await import('./sku-categories-server');
   const {env}=await import('cloudflare:workers');
   const {meta}=await (await import('./sites-reports')).ledger();
   const catalog=await readCategoryData(env.DB!,stores.map(s=>({id:s.id,clientId:s.client_id,name:s.name})),meta['/preview-products']);
   const totals=await Promise.all(stores.map(async s=>{
     const rows=catalog.products.filter(p=>p.storeId===s.id);
     const saved=await readState<import('./live-ozon').LivePrices>('ozon-live:v1:'+encodeURIComponent(s.id)+':prices');
     const offers=new Set((saved?.items??[]).filter((v)=>v.currency).map((v)=>v.offer));
     return [s.id,rows.length,rows.filter(p=>p.cataloged).length,rows.filter(p=>p.cataloged&&offers.has(p.offer)).length,!!s.sellerConfigured,!!s.performanceConfigured];
   }));
   return reply({ok:true,totals});
 }
 if(b.op==='job-history'&&j?.running&&j.ticket===b.ticket){
   const stores=await getStores();
   const history=await Promise.all(stores.map(async s=>({name:s.name,list:await stateRange<import('./inventory-types').StockSnapshot>('inventory-history:'+s.id+':')})));
   return reply({ok:true,history});
 }
 if(!j?.running||j.ticket!==b.ticket)return reply({ok:false},409);
 if(b.op==='job-progress'){
   const next={...j,at:Date.now(),message:String(b.message).slice(0,180),percent:b.percent,running:!b.done,failed:!!b.failed};
   return reply({ok:await compareState(queue,next,j)});
 }
 if(b.op==='job-list'){
   const stores=await getStores();
   const tags=await stateRange<import('./shop-vault').RecordRow>('shop-vault:v1:');
   return reply({ok:true,stores:stores.map(s=>{
     const tag=tags.find(x=>shopName(x.name)===s.name);
     return {name:s.name,id:s.id,seller:tag?.seller?.iv,ads:tag?.performance?.iv}
   })});
 }
 if(b.op==='job-stock'&&j.kind==='stock'){
   const r=await live({id:b.store,m:'stock'},true);
   return r.ok?r:reply({ok:true,error:'该店铺凭据已变更'});
 }
 if(b.op==='job-read'&&j.kind!=='stock'&&(j.kind==='all'||j.kind===(b.ads?'ads':'seller'))){
   const tags=await stateRange<import('./shop-vault').RecordRow>('shop-vault:v1:');
   const tag=tags.find(x=>shopName(x.name)===b.name)?.[b.ads?'performance':'seller']?.iv;
   if(!tag||tag!==b.tag)return reply({ok:true,status:403});
   return relay(b)
 }
 return reply({ok:false},403);
}
