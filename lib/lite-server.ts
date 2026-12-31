import {matchShops} from './lite-shops';
import {env} from 'cloudflare:workers';
import {cloudBase,prefix,stamp} from './cloud-ledger';
import {readState,reply,getStores,pageStates} from './server';
import {ledger} from './sites-reports';
import type {CloudDay} from './cloud-source';
import {plan,projectDays,validDay,type Change,type RecordRow,type SheetRow,type WindowData} from './lite-master';

const db=()=>env.DB!;
const root='lite:v1:',version=root+'rev',history=root+'history:',rows=root+'row:';
const changed='日报或母版已更新，请重新读取并预览';
type Revision={id:string;at:string};
const revision=()=>readState<Revision>(version);

export async function readRange(base:string,start:string,end:string){
 const from=prefix(base);
 const result=await db().prepare('SELECT key,value FROM monitor_state WHERE key>=? AND key<? ORDER BY key')
  .bind(from+start,from+end+'~').all<{key:string;value:string}>();
 return result.results.map(row=>{
  const block=JSON.parse(row.value) as CloudDay;
  const encoded=row.key.slice((from+block.day+':'+block.kind+':').length);
  const store=decodeURIComponent(encoded);
  if(!store||block.storeId&&block.storeId!==store)throw Error('日报中的店铺标识不一致');
  block.storeId=store;
  return block;
 });
}
export async function readMaster(start:string,end:string){
 // Store only a narrow window of overrides in request memory.
 const data=await db().prepare(`SELECT value FROM monitor_state WHERE
  (key>=? AND key<?) OR (key>=? AND key<?) ORDER BY key`)
  .bind(rows+'e:'+start,rows+'e:'+end+'~',rows+'f:',rows+'q:').all<{value:string}>();
 return data.results.map(x=>JSON.parse(x.value) as RecordRow);
}
export async function reportSource(id:string,first:string,last:string){
 const base=await cloudBase(id);
 const token=async()=>JSON.stringify(await Promise.all([revision(),readState(stamp(base))]));
 const before=await token();
 const records=await readMaster(first,last);
 const master=records.filter(r=>r.tab!=='数据修正');
 const edits=records.filter(r=>r.tab==='数据修正'&&r.cells[8]==='修正');
 return {
  async project(start:string,end:string){
   const raw=await readRange(base,start,end);
   const overrides=edits.filter(r=>String(r.cells[1])>=start&&String(r.cells[1])<=end);
   const result=projectDays(raw,[...master,...overrides]);
   return {days:result.days,facts:result.facts.filter(r=>r.state!=='原始')};
  },
  async verify(){if(before!==await token())throw Error(changed)}
 };
}
type Snapshot={id:string;base:string;mark:string|null;rev:Revision|null;records:RecordRow[];raw:CloudDay[];data:WindowData};
async function snapshot(req:Request){
 const q=new URL(req.url).searchParams,start=q.get('start')||'',end=q.get('end')||'';
 if(!validDay(start)||!validDay(end)||start>end||Date.parse(end)-Date.parse(start)>30*86400000)throw Error('日期范围应为 1 至 31 天');
 const {id}=await ledger(),base=await cloudBase(id);
 const readMark=async()=> (await db().prepare('SELECT value FROM monitor_state WHERE key=?').bind(stamp(base)).first<{value:string}>())?.value??null;
 const [rev,mark]=await Promise.all([revision(),readMark()]);
 const [records,raw,stores,recent]=await Promise.all([readMaster(start,end),readRange(base,start,end),getStores(),pageStates<Change>(history,'',100)]);
 if((await revision())?.id!==rev?.id||await readMark()!==mark)throw Error(changed);
 const {facts,totals,products,expenses}=projectDays(raw,records);
 const coverage=(['seller','ads'] as const).map(k=>{
  const list=raw.filter(b=>b.kind===k);
  return (k==='seller'?'销售':'广告')+' '+new Set(list.map(b=>b.day)).size+' 天，'+new Set(list.map(b=>b.storeId)).size+' 店';
 }).join(' ｜ ');
 const data:WindowData={start,end,revision:rev?.id??'',stores:stores.filter(s=>s.enabled).map(({id,name,sellerConfigured,performanceConfigured})=>({id,name,bound:!!(sellerConfigured||performanceConfigured)})),
   history:recent,master:records.filter(r=>r.tab!=='数据修正'),facts,totals,coverage,products,expenses};
 return {id,base,rev,mark,raw,records,data};
}

// Serialize competing edits with one revision per batch. An unsuccessful guard
// cannot write any row, and a failed insert rolls the entire D1 batch back.
async function save(s:Snapshot,changes:Change[],at:string){
 const next=JSON.stringify({id:crypto.randomUUID(),at});
 const statements=[db().prepare(`INSERT INTO monitor_state(key,value,updated_at)
  SELECT ?,?,? WHERE (SELECT value FROM monitor_state WHERE key=?) IS ?
  AND (SELECT value FROM monitor_state WHERE key=?) IS ?
  AND (SELECT value FROM monitor_state WHERE key='ledger:v1:active')=?
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
  .bind(version,next,at,version,s.rev?JSON.stringify(s.rev):null,stamp(s.base),s.mark,s.id)];
 const condition=' WHERE (SELECT value FROM monitor_state WHERE key=?)=?';
 for(let i=0;i<changes.length;i+=100){
  const patch=changes.slice(i,i+100).flatMap(c=>[
   [rows+c.key,JSON.stringify(c.after)],
   [history+at+':'+crypto.randomUUID(),JSON.stringify(c)]
  ]);
  statements.push(db().prepare(`INSERT OR REPLACE INTO monitor_state(key,value,updated_at)
    SELECT value->>0,value->>1,? FROM json_each(?)`+condition).bind(at,JSON.stringify(patch),version,next));
 }
 const results=await db().batch(statements);
 return results[0].meta.changes===1;
}
export async function liteLedger(req:Request,by:string){
 const s=await snapshot(req);
 if(req.method==='GET')return reply(s.data);
 const text=await req.text();
 if(text.length>1200000)throw Error('导入过大，请拆分批次');
 const body=JSON.parse(text) as {rows:SheetRow[];revision:string;digest?:string;action:string};
 if(!['preview','apply'].includes(body.action)||body.revision!==s.data.revision)return reply({error:changed},409);
 const at=new Date().toISOString(),{start,end,totals:before}=s.data;
 if(!Array.isArray(body.rows)||body.rows.length>2000)throw Error('每批请提交 1 至 2000 行');
 // Resolve again against this request's directory, even after a client preview.
 const matched=matchShops(body.rows,s.data.stores);
 if(matched.issues.length)return reply({error:'店铺绑定已变化或无法唯一匹配，请重新读取后核对',issues:matched.issues},409);
 const {records,changes}=plan(matched.rows,s.records,s.data.facts,new Set(s.data.stores.map(v=>v.id)),start,end,by,at);
 const after=projectDays(s.raw,records).totals;
 const input=JSON.stringify([s.id,s.base,s.mark,s.rev,s.data.stores,start,end,by,changes.map(c=>[c.key,c.after.cells])]);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input)))).join('.');
 if(body.action==='preview')return reply({changes,before,after,revision:s.data.revision,digest});
 if(body.digest!==digest||!await save(s,changes,at))return reply({error:changed},409);
 return reply({count:changes.length});
}
