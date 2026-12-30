import {normalizeAccountEmail,PermissionConflict,type AccountIdentity} from './account-permissions.ts';

export type PermissionManager={email:string;subjectId:string|null};
export type PermissionTransfer={id:string;fromEmail:string;fromSubjectId:string;toEmail:string;toSubjectId:string|null;createdAt:string;expiresAt:string};
export type GovernanceEvent={id:string;at:string;actor:string;action:'bootstrap'|'start-transfer'|'cancel-transfer'|'accept-transfer'|'bind-admin';target:string};
export type PermissionGovernance={revision:number;owner:PermissionManager&{subjectId:string};admins:PermissionManager[];pendingTransfer:PermissionTransfer|null;events:GovernanceEvent[]};
export type ManagementRole='owner'|'admin'|null;
export const TRANSFER_TTL=7*24*60*60*1000;

export function managementRole(book:PermissionGovernance|null,user:AccountIdentity):ManagementRole{
  if(!book)return null;
  if(book.owner.subjectId===user.userId)return 'owner';
  return book.admins.some(a=>a.subjectId===user.userId)?'admin':null;
}
export function bootstrapGovernance(user:AccountIdentity,legacy:PermissionManager[],at:string,uuid:()=>string):PermissionGovernance{
  if(!legacy.some(m=>m.subjectId===user.userId))throw new Error('FORBIDDEN');
  const email=normalizeAccountEmail(user.email);
  return {revision:1,owner:{email,subjectId:user.userId},admins:legacy.filter(m=>m.subjectId!==user.userId&&m.email!==email),pendingTransfer:null,
    events:[{id:uuid(),at,actor:email,action:'bootstrap',target:email}]};
}
export function bindLegacyAdmin(book:PermissionGovernance,user:AccountIdentity,isLegacyOwner:boolean,at:string,uuid:()=>string){
  const email=normalizeAccountEmail(user.email);
  if(!isLegacyOwner||!book.admins.some(a=>a.subjectId===null&&a.email===email))return book;
  return {...book,revision:book.revision+1,admins:book.admins.map(a=>a.subjectId===null&&a.email===email?{...a,subjectId:user.userId}:a),
    events:[{id:uuid(),at,actor:email,action:'bind-admin' as const,target:email},...book.events].slice(0,100)};
}
export function invitationFor(book:PermissionGovernance|null,user:AccountIdentity){
  const p=book?.pendingTransfer;
  if(!p||normalizeAccountEmail(user.email)!==p.toEmail||(p.toSubjectId!==null&&p.toSubjectId!==user.userId))return null;
  return p;
}
export function editGovernance(book:PermissionGovernance,raw:Record<string,unknown>,user:AccountIdentity,at:string,uuid:()=>string,knownTargetId:string|null=null):PermissionGovernance{
  if(!raw||raw.revision!==book.revision||!Number.isInteger(raw.revision))throw new PermissionConflict();
  if(raw.confirmed!==true)throw new Error('请核对接收账号并明确确认移交操作');
  const role=managementRole(book,user),email=normalizeAccountEmail(user.email),action=raw.action;
  let owner=book.owner,admins=book.admins,pendingTransfer=book.pendingTransfer,target='';
  if(action==='start-transfer'){
    if(role!=='owner')throw new Error('FORBIDDEN');
    if(pendingTransfer)throw new Error('已有待接收的移交，请先撤销后再发起');
    target=normalizeAccountEmail(raw.email);
    if(target===normalizeAccountEmail(owner.email)||knownTargetId===owner.subjectId)throw new Error('接收账号不能是当前所有人');
    pendingTransfer={id:uuid(),fromEmail:owner.email,fromSubjectId:owner.subjectId,toEmail:target,toSubjectId:knownTargetId,
      createdAt:at,expiresAt:new Date(Date.parse(at)+TRANSFER_TTL).toISOString()};
  }else if(action==='cancel-transfer'){
    if(role!=='owner')throw new Error('FORBIDDEN');
    if(!pendingTransfer||raw.transferId!==pendingTransfer.id)throw new Error('移交邀请已变化，请刷新后重试');
    target=pendingTransfer.toEmail;pendingTransfer=null;
  }else if(action==='accept-transfer'){
    const invitation=invitationFor(book,user);
    if(!invitation)throw new Error('FORBIDDEN');
    if(raw.transferId!==invitation.id||invitation.fromSubjectId!==owner.subjectId)throw new Error('移交邀请已变化，请刷新后重试');
    if(!Number.isFinite(Date.parse(at))||Date.parse(at)>=Date.parse(invitation.expiresAt))throw new Error('移交邀请已过期，请联系当前所有人重新发起');
    target=email;
    // This one state replacement changes both roles atomically; all other administrators survive.
    admins=admins.filter(a=>a.subjectId!==user.userId&&a.email!==email);
    if(!admins.some(a=>a.subjectId===owner.subjectId))admins=[...admins,{...owner}];
    owner={email,subjectId:user.userId};pendingTransfer=null;
  }else throw new Error('移交操作无效');
  return {...book,revision:book.revision+1,owner,admins,pendingTransfer,
    events:[{id:uuid(),at,actor:email,action,target} satisfies GovernanceEvent,...book.events].slice(0,100)};
}
