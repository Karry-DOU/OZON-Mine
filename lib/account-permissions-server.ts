import {owners} from './owner-policy';
import {authorize,readState,compareState,getStores} from './server';
import {emptyPermissions,normalizeAccountEmail,bindPendingGrants,grantedPriceAccess,editPriceGrant,mayChangeStorePrice,PermissionConflict,type PermissionBook,type AccountIdentity,type PriceAccess} from './account-permissions';
import {bootstrapGovernance,bindLegacyAdmin,managementRole,invitationFor,editGovernance,type PermissionGovernance,type PermissionManager} from './permission-governance';
const bookKey='account-price-permissions';
const governanceKey='price-permission-governance';
export async function accountIdentity(request:Request){
  const user=await authorize(request);
  if(request.method!=='GET'&&(request.headers.get('origin')!==new URL(request.url).origin||!request.headers.get('content-type')?.startsWith('application/json')))throw new Error('FORBIDDEN');
  return user;
}
export async function isWorkspaceOwner(user:AccountIdentity){
  // Bootstrap only the configured owner email, then use the stable Site account identity.
  // Never let a general first visitor become the owner.
  for(const email of owners()){
    const key='workspace-owner:'+encodeURIComponent(email);
    let binding=await readState<{subjectId:string}>(key);
    if(!binding&&normalizeAccountEmail(user.email)===email){
      await compareState(key,{subjectId:user.userId},null);
      binding=await readState<{subjectId:string}>(key);
    }
    if(binding?.subjectId===user.userId)return true;
  }
  return false;
}
// Scheduled jobs only use previously bound subjects. No e-mail bootstrap or grant binding.
export async function scheduledPriceAccess(userId:string):Promise<PriceAccess>{
  for(const email of owners()){
    const binding=await readState<{subjectId:string}>('workspace-owner:'+encodeURIComponent(email));
    if(binding?.subjectId===userId)return {isOwner:true,stores:[]};
  }
  const book=await readState<PermissionBook>(bookKey);
  return grantedPriceAccess(book??emptyPermissions(),{userId,email:''});
}
export async function priceAccessFor(user:AccountIdentity):Promise<PriceAccess>{
  if(await isWorkspaceOwner(user))return {isOwner:true,stores:[]};
  for(let attempt=0;attempt<4;attempt++){
    const stored=await readState<PermissionBook>(bookKey),book=stored||emptyPermissions();
    const next=bindPendingGrants(book,user,new Date().toISOString(),()=>crypto.randomUUID());
    if(next===book)return grantedPriceAccess(book,user);
    if(await compareState(bookKey,next,stored))return grantedPriceAccess(next,user);
  }
  throw new Error('授权状态正在更新，请稍后重试');
}
export async function assertWorkspaceOwner(request:Request){
  const user=await accountIdentity(request);
  if(!await isWorkspaceOwner(user))throw new Error('FORBIDDEN');
  return user;
}
export async function canChangeStorePrice(user:AccountIdentity,id:string,clientId:string){
  return mayChangeStorePrice(await priceAccessFor(user),id,clientId);
}
async function legacyManagers():Promise<PermissionManager[]>{
  return Promise.all(owners().map(async email=>({email,subjectId:(await readState<{subjectId:string}>('workspace-owner:'+encodeURIComponent(email)))?.subjectId||null})));
}
export async function permissionGovernanceFor(user:AccountIdentity){
  // Legacy configuration bootstraps this module once; it never overrides a completed transfer.
  const legacy=await isWorkspaceOwner(user);
  for(let attempt=0;attempt<4;attempt++){
    const stored=await readState<PermissionGovernance>(governanceKey);
    if(!stored&&!legacy)return null;
    const managers=await legacyManagers();
    // An administrator signing in first must never inherit the owner's role.
    if(!stored&&managers[0]?.email!==normalizeAccountEmail(user.email)){
      if(!legacy)return null;
      return {owner:{email:managers[0].email,subjectId:managers[0].subjectId||''},
        admins:managers.slice(1),revision:0,pendingTransfer:null,events:[]} as PermissionGovernance;
    }
    const at=new Date().toISOString(),uuid=()=>crypto.randomUUID();
    let next=stored?bindLegacyAdmin(stored,user,legacy,at,uuid):bootstrapGovernance(user,managers,at,uuid);
    if(stored&&legacy&&managementRole(next,user)===null){
      const email=normalizeAccountEmail(user.email);
      if(next.owner.email===email||next.admins.some(m=>m.email===email))throw Error('FORBIDDEN');
      next={...next,revision:next.revision+1,admins:[...next.admins,{email,subjectId:user.userId}],
        events:[{id:uuid(),at,actor:email,action:'bind-admin' as const,target:email},...next.events].slice(0,100)};
    }
    if(next===stored)return stored;
    if(await compareState(governanceKey,next,stored))return next;
  }
  throw new Error('管理权状态正在更新，请稍后重试');
}
export async function permissionsView(user:AccountIdentity){
  const [access,stores,governance]=await Promise.all([priceAccessFor(user),getStores(),permissionGovernanceFor(user)]);
  const available=stores.map(s=>({id:s.id,name:s.name,clientId:s.client_id,enabled:s.enabled}));
  const allowed=available.filter(s=>s.enabled&&mayChangeStorePrice(access,s.id,s.clientId));
  const role=managementRole(governance,user),canManage=role!==null,invitation=invitationFor(governance,user);
  return {me:{email:user.email,isOwner:access.isOwner,canWrite:allowed.length>0,stores:allowed.map(s=>({id:s.id,name:s.name})),managementRole:role,canManage},
    ...(canManage?{book:await readState<PermissionBook>(bookKey)||emptyPermissions(),stores:available,governance}:{}),
    ...(invitation?{invitation:{...invitation,revision:governance!.revision}}:{}),
  };
}
export async function changePermission(user:AccountIdentity,raw:unknown){
  const governance=await permissionGovernanceFor(user),body=raw as Record<string,unknown>;
  if(!governance)throw new Error('FORBIDDEN');
  if(typeof body?.action==='string'&&['start-transfer','cancel-transfer','accept-transfer'].includes(body?.action)){
    if(!governance.revision)throw Error('FORBIDDEN');
    let targetId:string|null=null;
    if(body.action==='start-transfer'){
      if(managementRole(governance,user)!=='owner')throw new Error('FORBIDDEN');
      const targetEmail=normalizeAccountEmail(body.email),book=await readState<PermissionBook>(bookKey);
      const candidates=[governance.owner,...governance.admins,...await legacyManagers(),...(book?.grants||[])]
        .filter(m=>m.email===targetEmail&&m.subjectId).map(m=>m.subjectId!);
      const ids=[...new Set(candidates)];
      if(ids.length>1)throw new Error('目标邮箱存在不一致的账号绑定，请核实身份后再移交');
      targetId=ids[0]||null;
    }
    const next=editGovernance(governance,body,user,new Date().toISOString(),()=>crypto.randomUUID(),targetId);
    if(!await compareState(governanceKey,next,governance))throw new PermissionConflict();
    return permissionsView(user);
  }
  if(!managementRole(governance,user))throw new Error('FORBIDDEN');
  const stored=await readState<PermissionBook>(bookKey),book=stored||emptyPermissions();
  const stores=(await getStores()).map(s=>({id:s.id,name:s.name,clientId:s.client_id,enabled:s.enabled}));
  const next=editPriceGrant(book,body,user,true,owners(),stores,new Date().toISOString(),()=>crypto.randomUUID());
  if(!await compareState(bookKey,next,stored))throw new PermissionConflict();
  return permissionsView(user);
}
