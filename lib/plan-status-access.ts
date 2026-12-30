import {configuredOwner} from './owner-policy';
import type {ChatGPTUser} from '../app/chatgpt-auth';
import {compareState,readState,type Store} from './server';
import {isWorkspaceOwner} from './account-permissions-server';

export type PlanStoreScope={storeId:string;clientId:string};


const editorBindingKey='plan-status-editor-subject';

async function isNamedPlanEditor(user:ChatGPTUser){
  if(!user.userId||!user.email)return false;
  const bound=await readState<string>(editorBindingKey);
  if(bound!==null)return bound===user.userId;
  if(!configuredOwner(user.email))return false;
  // This site previously verified this exact address. If present, use that
  // identity to reject a recycled address; the plan grant has its own binding.
  const previouslyVerified=await readState<string>('access-log-reader-subject');
  if(previouslyVerified!==null&&previouslyVerified!==user.userId)return false;
  if(await compareState(editorBindingKey,user.userId,null))return true;
  return (await readState<string>(editorBindingKey))===user.userId;
}

export async function editablePlanStores(user:ChatGPTUser,stores:Store[]):Promise<PlanStoreScope[]>{
  if(!await isWorkspaceOwner(user)&&!await isNamedPlanEditor(user))return [];
  return stores.map(store=>({storeId:store.id,clientId:store.client_id}));
}
