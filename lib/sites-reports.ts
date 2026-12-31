import {env} from 'cloudflare:workers';
import {liteId,liteMeta,seedKey,type Seed} from './lite-source';
const db=()=>env.DB!;
const root='ledger:v1:';
const head=root+'active';
const bindings=()=>env as unknown as {SYNC_VERIFY_KEY?:string;LEDGER_OWNER_EMAIL?:string;LEDGER_SYNC_EMAIL?:string;LEDGER_ADMIN_EMAIL?:string};
export function isOwner(email:string){
 const owner=import.meta.env.DEV?'seedy@sites.test':bindings().LEDGER_OWNER_EMAIL;
 return !!owner && owner.trim().toLowerCase()===email.trim().toLowerCase();
}
export function canReadLedger(email:string){
 const operator=import.meta.env.DEV?'operator@sites.test':bindings().LEDGER_SYNC_EMAIL;
 return isOwner(email)|| (!!operator && operator.trim().toLowerCase()===email.trim().toLowerCase());
}
const queueKey='python:manual-sync';
export async function pendingSync(){
 return (await db().prepare('SELECT value FROM monitor_state WHERE key=?').bind(queueKey).first<{value:string}>())?.value??null;
}
async function active(){
 return (await db().prepare('SELECT value FROM monitor_state WHERE key=?').bind(head).first<{value:string}>())?.value||null;
}
export type LedgerMeta={
 [path:string]:unknown;shops:import('./server').Store[];generated:string;versions:number[];filters:(string|number)[][];clusters:Record<string,import('./inventory-types').StockSnapshot>;has_inventory:boolean;
 '/admin/stores':{stores:{name:string;skus:number;operations:boolean;inventory:boolean}[]};
 '/preview-products':import('./sku-categories-server').MasterProduct[];'/period-rule':{today:string;latest:string;weekday?:number;first?:string;standalone?:boolean};
 '/data':{publication:object;ver?:number;periods?:unknown[];issues?:unknown[]};
 '/workbench-context':{items?:unknown[];ver:number;bizCalendar?:Record<string,string>;standalone?:boolean};
 '/fx'?:{rates?:Record<string,number>;calendar?:Record<string,string>;history?:unknown[]};
};
type LedgerReport={reportVersion:number;periods:{start:string;end:string;ad:{until:string};until?:string|null}[];unresolved:unknown[]};
async function read<T=LedgerReport>(id:string,k:string) {
 const row=await db().prepare('SELECT value FROM monitor_state WHERE key=?').bind(root+id+':'+k).first<{value:string}>();
 if(!row)throw Error('该范围还没有同步数据');
 const bytes=Uint8Array.from(atob(row.value),c=>c.charCodeAt(0));
 return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json() as T;
}
export async function ledger(){
 const id=await active();
 if(!id||id===liteId){
  const {readState,stateRange}=await import('./server');
  const {today}=await import('./report-jobs');
  const rev=()=>readState<{id:string;at:string}>('lite:v1:rev');
  const before=await rev();
  const [seed,products]=await Promise.all([readState<Seed>(seedKey),stateRange<import('./lite-master').RecordRow>('lite:v1:row:p:')]);
  if((id&&(!seed||!before))||before?.id!==(await rev())?.id||id!==await active())throw Error('精简母版状态已变化，请重新读取');
  const day=today();
  return {meta:liteMeta(seed,products,day,before?.at??''),id:id??'',revision:'lite:'+day+':'+(before?.id??'')};
 }
 const meta=await read<LedgerMeta>(id,'meta');
 return {meta,id,revision:id};
}
// Keep the old release behind the server-owned migration pointer. No caller
// can choose an arbitrary ledger or retrieve its raw shop or order records.
export async function archivedLedger(version:string|null){
 const {readState}=await import('./server');
 const id=(await readState<Seed>(seedKey))?.archive;
 if(!id||id===liteId||!await db().prepare('SELECT 1 FROM monitor_state WHERE key=?').bind(root+id+':meta').first())return null;
 const meta=await read<LedgerMeta>(id,'meta');
 const versions=meta.versions??[];
 const summary={generated:meta.generated,versions,latest:meta['/period-rule']?.latest,
   stores:meta.shops?.length,products:meta['/preview-products']?.length};
 if(version===null)return summary;
 const v=versions.find(x=>String(x)===version);
 if(v===undefined)throw Error('归档版本不存在');
 const index=meta.filters?.find(f=>f.slice(0,4).every(x=>x===''))?.[4]??0;
 const report=await read<{reportVersion:number;periods:Array<{start:string;end:string;sales?:number;orders?:number;units?:number}>}>(id,v+'/week/'+index);
 if(report.reportVersion!==v)throw Error('归档版本不一致');
 const periods=report.periods.map(p=>({start:p.start,end:p.end,sales:p.sales,orders:p.orders,units:p.units}));
 return {...summary,version:v,periods};
}

export async function ingest(req:Request){
 const reply=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
 const deny=()=>reply({ok:false},403);
 const pub=bindings().SYNC_VERIFY_KEY;
 if(!pub||req.headers.has('origin')||req.headers.has('oai-authenticated-user-id')||req.headers.get('content-type')!=='application/json')return deny();
 const ts=req.headers.get('X-Sync-Time')||'';
 if(!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300||Number(req.headers.get('content-length')||Infinity)>1800000)return deny();
 const body=await req.text();
 try {
   const key=await crypto.subtle.importKey('raw',Uint8Array.from(pub.match(/../g)!,x=>parseInt(x,16)),{name:'Ed25519'},false,['verify']);
   const sig=Uint8Array.from(atob(req.headers.get('X-Sync-Signature')||''),s=>s.charCodeAt(0));
   if(!await crypto.subtle.verify('Ed25519',key,sig,new TextEncoder().encode(ts+'.'+body)))return deny();
 }catch{return deny()}
 const {id,op,rows,count,previous}=JSON.parse(body);
 if(!/^[0-9a-f]{32}$/.test(id))return deny();
 const prefix=root+id+':',now=new Date().toISOString();
 const current=await active();
 if(current===liteId)return reply({ok:false,error:'旧母版同步已停用'},409);
 if(typeof op==='string'&&op.startsWith('job-'))return (await import('./report-jobs')).signed(JSON.parse(body));
 if(op==='activate'&&JSON.parse(body).protocol!==2)return deny();
 if(op==='poll')return reply({ok:true,pending:await pendingSync(),active:current});
 if(op==='done'){
   const ticket=JSON.parse(body).ticket;
   if(!ticket||id!==current)return deny();
   await db().prepare('DELETE FROM monitor_state WHERE key=? AND value=?').bind(queueKey,ticket).run();
   return reply({ok:true});
 }
 if(op==='stage'){
   if(id===current||!Array.isArray(rows)||!rows.length||rows.length>36)return deny();
   const statements=rows.map(([k,v]:string[])=>{
     if(!/^(meta|\d+\/(week|month)\/\d+|stock\/\d+|pin\/\d+\/\d+)$/.test(k)||!v||v.length>1700000)throw Error('invalid row');
     return db().prepare('INSERT OR IGNORE INTO monitor_state(key,value,updated_at) VALUES(?,?,?)').bind(prefix+k,v,now)
   });
   await db().batch(statements);
   return reply({ok:true});
 }
 const size=await db().prepare('SELECT count(*) AS n FROM monitor_state WHERE key>=? AND key<?').bind(prefix,prefix+'~').first<{n:number}>();
 if(op==='activate'){
   if(!count||size?.n!==count||current!==previous)return reply({ok:false},409);
   const meta=await read<LedgerMeta>(id,'meta');
   const week=await read(id,meta.versions[0]+'/week/0');
   if(week.reportVersion!==meta['/workbench-context'].ver||!week.periods.length)return deny();
   if(previous){
    const {anchor,stamp}=await import('./cloud-ledger');
    await db().prepare('INSERT OR IGNORE INTO monitor_state SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM monitor_state WHERE key=? AND value=?) AND EXISTS (SELECT 1 FROM monitor_state WHERE key=?)')
     .bind(anchor,JSON.stringify(previous),now,head,previous,stamp(previous)).run();
   }
   const changed=previous===null?
    await db().prepare('INSERT OR IGNORE INTO monitor_state(key,value,updated_at) VALUES(?,?,?)').bind(head,id,now).run():
    await db().prepare('UPDATE monitor_state SET value=?,updated_at=? WHERE key=? AND value=?').bind(id,now,head,previous).run();
   if(!changed.meta.changes)return reply({ok:false},409);
   // Keep the active release and its predecessor, never purge an in-flight upload.
   const saved='ledger:retained';
   await db().batch([
     db().prepare(`DELETE FROM monitor_state WHERE key GLOB 'ledger:v1:*:*'
       AND substr(key,11,32) NOT IN (?,?) AND substr(key,43,1)=':'
       AND EXISTS (SELECT 1 FROM monitor_state WHERE key=? AND value=?)
       AND (updated_at < ? OR substr(key,11,32)=(SELECT value FROM monitor_state WHERE key=?))`)
       .bind(id,previous??'',head,id,new Date(Date.now()-86400000).toISOString(),saved),
     db().prepare('INSERT OR REPLACE INTO monitor_state(key,value,updated_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM monitor_state WHERE key=? AND value=?)')
       .bind(saved,previous??'',now,head,id)
   ]);
   return reply({ok:true})
 }
 if(op!=='check')return deny();
 let summary={};
 if(current===id){
   const m=await read<LedgerMeta>(id,'meta');
   const w=await read(id,m.versions[0]+'/week/0');
   const mo=await read(id,m.versions[0]+'/month/0');
   summary={versions:m.versions,weeks:w.periods.length,months:mo.periods.length,skus:m['/preview-products'].length,latest:m['/period-rule'].latest};
 }
 return reply({ok:true,active:current,count:size?.n,...summary});
}
export async function report(params:URLSearchParams){
 const path=params.get('path')||'';
 const {meta,id,revision}=await ledger();
 const reply=(val:unknown,status=200)=>Response.json(val,{status,headers:{'Cache-Control':'private, no-store'}});
 if(path==='/inventory/view'||(path==='/compare'&&params.get('page')==='6'))
   return reply({error:'母版库存周报已停用，请使用库存总览的周期对比'},410);
 if(path==='/data'){const data=meta[path];return reply({...data,revision,publication:{...data.publication,today:(await import('./report-jobs')).today()}})}
 if(path==='/workbench-context')return reply({...meta[path],synced:meta.generated,revision});
 if(path==='/period-rule'){
   const cloud=await (await import('./cloud-ledger')).published(id);
   return reply({...meta[path],cloud:cloud&&{...cloud,today:(await import('./report-jobs')).today()}});
 }
 const scope=['shop','project','sub','product'].map(k=>params.get(k)||'');
 if(!id||id===liteId){
   if(path==='/settings/fees')return reply({error:'请在数据中心的「费用待确认」中维护精简母版'},409);
   if(path!=='/compare'||!['0','5','8'].includes(params.get('page')||''))
     return reply({error:'旧母版报表已停用，请在数据中心中查看云端明细和分类汇总'},410);
   if(Number(params.get('reportVersion'))!==meta.versions[0]||Number(params.get('head'))!==meta.versions[0])
     return reply({error:'母版已更新，请刷新'},409);
   const view=await (await import('./cloud-view')).cloudView(id,meta,params,scope);
   if((await ledger()).revision!==revision)return reply({error:'母版已更新，请刷新'},409);
   return reply(view);
 }
 if(path==='/settings/fees')return reply(meta[path]);
 const entry=meta.filters.find((row)=>scope.every((v,i)=>row[i]===v));
 if(!entry)return reply({error:'该组合暂无数据'},404);
 const idx=entry[4];
 if(path==='/ledger/export'){
   const version=meta.versions[0];
   if(params.get('head')!==String(version)||params.get('revision')!==id)
     return reply({error:'账本已更新，请刷新后重新导出'},409);
   // Weekly periods cover the ledger once. Monthly aggregates would duplicate detail rows.
   const {reportVersion,periods,unresolved}=await read(id,version+'/week/'+idx);
   if(reportVersion!==version)return reply({error:'报表版本不一致，请重新同步账本'},409);
   if(!periods.length)return reply({error:'当前版本没有可导出的周期'},404);
   return reply({reportVersion,periods,unresolved});
 }
 if(path!=='/compare')return reply({error:'工作台仅支持查询'},403);
 const ver=Number(params.get('reportVersion'));
 if(!meta.versions.includes(ver)||Number(params.get('head'))!==meta.versions[0])return reply({error:'账本已更新，请刷新'},409);
 const mode=params.get('mode')==='month'?'month':'week';
 if(params.get('cloud')==='1'&&ver===meta.versions[0]&&['0','5','8'].includes(params.get('page')||'')){
   return reply(await (await import('./cloud-view')).cloudView(id,meta,params,scope));
 }
 const data=await read(id,ver+'/'+mode+'/'+idx);
 const starts=new Set(params.getAll('start'));
 data.periods=data.periods.filter((p)=>starts.has(p.start));
 if(!data.periods.length)return reply({error:'所选周期暂无数据'},400);
 const page=params.get('page'),today=meta['/period-rule'].today;
 if(page!=='8')data.unresolved=[];
 for(const p of data.periods){
   if(page==='5')p.until=p.ad.until!==p.end||p.end===today?p.ad.until:null;
 }
 return reply(data)
}
