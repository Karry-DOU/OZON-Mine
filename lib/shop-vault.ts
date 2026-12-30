import {env} from 'cloudflare:workers';
import {ledger} from './sites-reports';
import {authorize,StateConflictError,versionedRange,versionedState,writeStateIfUnchanged,readState,reply,stateRange,type Store} from './server';
import {isWorkspaceOwner} from './account-permissions-server';

const prefix='shop-vault:v1:';
const secrets=()=>env as unknown as {STORE_KEY_V1?:string;STORE_KEY_V2?:string};
type SecretBox={version?:2;iv:string;ciphertext:string};
export type RecordRow={name:string;deleted?:boolean;seller?:SecretBox;performance?:SecretBox};
const normalize=(name:string)=>name.normalize('NFKC').trim().toLowerCase();
export const shopName=(name:string)=>normalize(name)==='hydrolab'?'Hydrolab':name;
const rowKey=(name:string)=>prefix+encodeURIComponent(normalize(name));
const base64=(b:Uint8Array)=>btoa(String.fromCharCode(...b));

async function seal(name:string,kind:'seller'|'performance',client:string,secret:string):Promise<SecretBox>{
 const hex=secrets().STORE_KEY_V2;
 if(!hex||!/^([a-f0-9]{2}){32}$/.test(hex))throw Error('VAULT_UNAVAILABLE');
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(hex.match(/../g)!,s=>parseInt(s,16)),'AES-GCM',false,['encrypt']);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const enc=new TextEncoder();
 const data=enc.encode(JSON.stringify([client,secret]));
 try{
   const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(rowKey(name)+':'+kind)},key,data);
   return {version:2,iv:base64(iv),ciphertext:base64(new Uint8Array(bytes))};
 }finally{data.fill(0)}
}

type ShopInfo={name:string;skus:number;operations:boolean;inventory:boolean;configured:boolean;performance:boolean};
function directory(meta:import('./sites-reports').LedgerMeta,rows:RecordRow[]){
 const result=new Map<string,ShopInfo>();
 for(const s of meta['/admin/stores'].stores){
   result.set(normalize(s.name),{name:shopName(s.name),skus:(result.get(normalize(s.name))?.skus??0)+s.skus,operations:!!s.operations,inventory:!!s.inventory,configured:false,performance:false});
 }
 for(const r of rows){
   const id=normalize(r.name);
   if(r.deleted){result.delete(id);continue}
   const old=result.get(id);
   result.set(id,{name:old?.name??shopName(r.name),skus:old?.skus??0,operations:!!old?.operations,inventory:!!old?.inventory,configured:!!r.seller&&!!(r.seller.version===2?secrets().STORE_KEY_V2:secrets().STORE_KEY_V1),performance:!!r.performance&&!!(r.performance.version===2?secrets().STORE_KEY_V2:secrets().STORE_KEY_V1)});
 }
 return Array.from(result.values());
}

export async function workspaceShops(meta:import('./sites-reports').LedgerMeta):Promise<Store[]>{
 const rows=await stateRange<RecordRow>(prefix);
 const list=directory(meta,rows);
 const existing=new Map<string,Store>();
 for(const s of meta.shops)if(!existing.has(normalize(s.name)))existing.set(normalize(s.name),{...s,name:shopName(s.name)});
 // Historical shop identities must remain queryable after removal.
 const stores=[...Array.from(existing.values()).map((s:Store)=>({...s,sellerConfigured:list.some(r=>r.name===s.name&&r.configured),performanceConfigured:list.some(r=>r.name===s.name&&r.performance)})),
   ...list.filter(r=>!existing.has(normalize(r.name))).map(r=>({name:r.name,id:'cloud-'+encodeURIComponent(normalize(r.name)),client_id:'',api_key:'',enabled:true,timezone:'Europe/Moscow',sellerConfigured:r.configured,performanceConfigured:r.performance}))];
 return Promise.all(stores.map(async s=>{
   const offline={...s,api_key:'',client_id:'offline-'+s.id,sellerConfigured:false};
   if(!s.sellerConfigured)return offline;
   try{return await withShopKey(s.name,'seller',async client_id=>({...s,client_id,api_key:''}))}
   catch{return offline}
 }));
}

export async function sellerStore(s:Store):Promise<Store>{
 if(!s.sellerConfigured)throw Error('请在店铺 API 配置中重新保存 Seller 凭据');
 return withShopKey(s.name,'seller',async(id,secret)=>{
   if(s.client_id!==id)throw Error('凭据已变更，请刷新');
   return {...s,api_key:secret};
 });
}

export async function manageShops(req:Request){
 try {
   const user=await authorize(req);
   if(!await isWorkspaceOwner(user))return reply({error:'仅工作台管理员可操作店铺凭据'},403);
   const {meta}=await ledger();
   const list=async(conflictKey?:string)=>{
     const records=await versionedRange<RecordRow>(prefix);
     const versions=new Map(records.map(r=>[r.key,r.updatedAt]));
     const stores=directory(meta,records.map(r=>r.value)).map(s=>({...s,updatedAt:versions.get(rowKey(s.name))??null}));
     // Never expose raw vault rows, including ciphertext, in conflict responses.
     return conflictKey?reply({code:'STATE_CONFLICT',error:'店铺配置已更新，已自动刷新，请核对后重新保存',
       latest:stores,updatedAt:versions.get(conflictKey)??null},409):reply({stores});
   };
   if(req.method==='GET')return await list();
   if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin)return reply({error:'来源校验失败，请从工作台重新打开'},403);
   if(!req.headers.get('content-type')?.startsWith('multipart/form-data;')||Number(req.headers.get('content-length')||0)>16384)return reply({error:'请求格式不正确'},400);
   const form=await req.formData();
   const field=(k:string)=>{const v=form.get(k);return typeof v==='string'?v.trim():''};
   const requested=field('name'),op=field('op');
   if(!normalize(requested)||requested.length>80||/[\x00-\x1f\x7f]/.test(requested))return reply({error:'请输入有效的店铺名称'},400);
   const key=rowKey(requested),{value:previous,updatedAt}=await versionedState<RecordRow>(key);
   const source=meta['/admin/stores'].stores.find((r)=>normalize(r.name)===normalize(requested));
   const exists=previous?!previous.deleted:!!source;
   if(op==='create'&&exists)return await list(key);
   if(op!=='create'&&(!form.has('expectedUpdatedAt')||(field('expectedUpdatedAt')||null)!==updatedAt))return await list(key);
   if(op!=='create'&&!exists)return reply({error:'店铺已移除，请刷新'},404);
   const name=shopName(source?.name||previous?.name||requested);
   const next:RecordRow=previous&&!previous.deleted?{...previous}:{name};
   next.name=name;
   const client=field('client_id'),secret=field('api_key');
   if(['create','save','perf-save'].includes(op)){
     const ad=op==='perf-save';
     if(op!=='create'||client||secret){
       if(!(ad?/^[!-~]{1,512}$/:/^[0-9]{1,30}$/).test(client)||!/^[!-~]{1,512}$/.test(secret))
         return reply({error:ad?'请填写完整的 Client ID 和 Client Secret':'请填写数字 Client-Id 和有效的 Api-Key'},400);
       const kind=ad?'performance':'seller';
       next[kind]=await seal(name,kind,client,secret);
     }
   }else if(['remove','perf-remove','delete'].includes(op)){
     if(field('confirm')!==name)return reply({error:'请核对店铺名称后确认'},400);
     if(op==='delete'){delete next.seller;delete next.performance;next.deleted=true}
     else if(op==='remove')delete next.seller;
     else delete next.performance;
   }else return reply({error:'此操作未开放，保存凭据不会自动请求 Ozon'},400);
   try{await writeStateIfUnchanged(key,next,updatedAt)}
   catch(error){if(error instanceof StateConflictError)return await list(key);throw error}
   return await list();
 }catch(e){
   const code=e instanceof Error?e.message:'';
   if(code==='UNAUTHORIZED')return reply({error:'请重新登录工作台'},401);
   if(code==='FORBIDDEN')return reply({error:'当前身份或请求来源未获授权'},403);
   return reply({error:code==='VAULT_UNAVAILABLE'?'尚未配置凭据加密服务':'店铺配置暂不可用，请刷新后重试'},503);
 }
}

export async function withShopKey<T>(name:string,kind:'seller'|'performance',run:(id:string,secret:string)=>Promise<T>){
 const record=await readState<RecordRow>(rowKey(name));
 const box=record?.[kind];
 if(!box||record?.deleted)throw Error('未配置凭据');
 const hex=box.version===2?secrets().STORE_KEY_V2:secrets().STORE_KEY_V1;
 if(!hex)throw Error('旧凭据缺少原密钥，请在店铺 API 配置中重新保存凭据');
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(hex.match(/../g)!,s=>parseInt(s,16)),'AES-GCM',false,['decrypt']);
 const decode=(s:string)=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
 const bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(box.iv),additionalData:new TextEncoder().encode(rowKey(name)+':'+kind)},key,decode(box.ciphertext)));
 try{
   const [id,secret]=JSON.parse(new TextDecoder().decode(bytes));
   const result=await run(id,secret);
   if((await readState<RecordRow>(rowKey(name)))?.[kind]?.iv!==box.iv)throw Error('凭据已变更');
   return result;
 }finally{bytes.fill(0)}
}
