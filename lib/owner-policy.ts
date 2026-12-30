import {env} from 'cloudflare:workers';
import {ownerEmailList} from './account-permissions';
export function owners(){
  const config=env as unknown as {LEDGER_OWNER_EMAIL?:string; LEDGER_ADMIN_EMAIL?:string};
  if(import.meta.env.DEV)return ['seedy@sites.test','operator@sites.test'];
  if(!config.LEDGER_OWNER_EMAIL)return [];
  return ownerEmailList([config.LEDGER_OWNER_EMAIL,config.LEDGER_ADMIN_EMAIL].filter(Boolean).join(','));
}
export function configuredOwner(email?:string|null) {
  const list = owners();
  return !!email && Array.from(list).includes(email.trim().toLowerCase());
}
