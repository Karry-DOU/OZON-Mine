export type AccountIdentity={userId:string;email:string};
export type PermissionStore={id:string;name:string;clientId:string;enabled:boolean};
export type StorePermission=Pick<PermissionStore,'id'|'name'|'clientId'>;
export type PriceGrant={id:string;email:string;subjectId:string|null;active:boolean;stores:StorePermission[];createdAt:string;updatedAt:string;updatedBy:string};
export type PermissionEvent={id:string;at:string;actor:string;action:'grant'|'update'|'revoke'|'bind';email:string;stores:string[]};
export type PermissionBook={revision:number;grants:PriceGrant[];events:PermissionEvent[]};
export type PriceAccess={isOwner:boolean;stores:StorePermission[]};
export const emptyPermissions=():PermissionBook=>({revision:0,grants:[],events:[]});
export class PermissionConflict extends Error{constructor(){super('授权列表已更新，请刷新后核对再保存');this.name='PermissionConflict';}}
export function normalizeAccountEmail(raw:unknown){
  if(typeof raw!=='string')throw new Error('请填写对方登录工作台的账号邮箱');
  const email=raw.trim().toLowerCase();
  if(email.length>254||!/^([^\s<>@]+)@([^\s<>@]+)\.[^\s<>@]+$/.test(email))throw new Error('账号邮箱格式无效');
  return email;
}
export function ownerEmailList(raw:string|undefined){
  return (raw||'').split(/[,;\n]/).map(s=>s.trim().toLowerCase()).filter(Boolean);
}
export function grantedPriceAccess(book:PermissionBook,user:AccountIdentity,isOwner=false):PriceAccess{
  const stores=new Map<string,StorePermission>();
  for(const grant of book.grants){
    if(!grant.active||grant.subjectId!==user.userId)continue;
    for(const s of grant.stores)stores.set(s.id+'|'+s.clientId,s);
  }
  return {isOwner,stores:[...stores.values()]};
}
export function mayChangeStorePrice(access:PriceAccess,id:string,clientId:string){
  return access.isOwner||access.stores.some(s=>s.id===id&&s.clientId===clientId);
}
function addEvent(book:PermissionBook,event:PermissionEvent){
  return {...book,revision:book.revision+1,events:[event,...book.events].slice(0,100)};
}
export function bindPendingGrants(book:PermissionBook,user:AccountIdentity,at:string,uuid:()=>string){
  const email=normalizeAccountEmail(user.email);
  const pending=book.grants.filter(g=>g.active&&g.subjectId===null&&g.email===email);
  if(!pending.length)return book;
  let next={...book,grants:book.grants.map(g=>pending.some(p=>p.id===g.id)?{...g,subjectId:user.userId}:g)};
  for(const g of pending)next=addEvent(next,{id:uuid(),at,actor:email,action:'bind',email,stores:g.stores.map(s=>s.name)});
  return next;
}
export function editPriceGrant(book:PermissionBook,raw:Record<string,unknown>,actor:AccountIdentity,isOwner:boolean,owners:string[],stores:PermissionStore[],at:string,uuid:()=>string){
  if(!isOwner)throw new Error('FORBIDDEN');
  if(!raw||!Number.isInteger(raw.revision)||raw.revision!==book.revision)throw new PermissionConflict();
  const action=raw.action;
  if(typeof action!=='string'||!['grant','update','revoke'].includes(action))throw new Error('授权操作无效');
  const existing=action==='grant'?book.grants.find(g=>g.email===normalizeAccountEmail(raw.email)):book.grants.find(g=>g.id===raw.grantId);
  if(action!=='grant'&&!existing)throw new Error('授权记录不存在');
  const email=existing?.email||normalizeAccountEmail(raw.email);
  if(owners.includes(email)||existing?.subjectId===actor.userId)throw new Error('所有者权限受保护，不能在此修改');
  if(action==='revoke'){
    if(!existing!.active)throw new Error('该账号已撤销授权');
    const grants=book.grants.map(g=>g.id===existing!.id?{...g,active:false,updatedAt:at,updatedBy:actor.email}:g);
    return addEvent({...book,grants},{id:uuid(),at,actor:actor.email,action:'revoke',email,stores:existing!.stores.map(s=>s.name)});
  }
  if(action==='grant'&&existing?.active)throw new Error('该账号已有授权，请点击「修改店铺范围」');
  if(!Array.isArray(raw.storeIds)||raw.storeIds.length===0||raw.storeIds.length>200||!raw.storeIds.every((v:unknown)=>typeof v==='string'))throw new Error('请至少选择一家允许改价的店铺');
  const ids=[...new Set<string>(raw.storeIds)];
  const scope=ids.map(id=>{
    const s=stores.find(s=>s.id===id&&s.enabled);if(!s)throw new Error('所选店铺已停用或不存在，请刷新店铺列表');
    return {id:s.id,name:s.name,clientId:s.clientId};
  });
  if(!existing&&book.grants.length>=200)throw new Error('最多管理 200 个授权账号');
  const grant:PriceGrant={id:existing?.id||uuid(),email,subjectId:existing?.subjectId||null,active:true,stores:scope,
    createdAt:existing?.createdAt||at,updatedAt:at,updatedBy:actor.email};
  const grants=existing?book.grants.map(g=>g.id===existing.id?grant:g):[...book.grants,grant];
  return addEvent({...book,grants},{id:uuid(),at,actor:actor.email,action:action==='update'&&existing?.active?'update':'grant',email,stores:scope.map(s=>s.name)});
}
