import type {ChatGPTUser} from '../app/chatgpt-auth';
import {isWorkspaceOwner} from './account-permissions-server';
import {canReadLedger} from './sites-reports';

export async function canReadAccessLog(user:Pick<ChatGPTUser,'userId'|'email'>|null):Promise<boolean>{
  if(!user?.userId||!user.email||!canReadLedger(user.email))return false;
  return isWorkspaceOwner({userId:user.userId,email:user.email});
}
