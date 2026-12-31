import {assertWorkspaceOwner} from '../../../lib/account-permissions-server';
import {failure} from '../../../lib/server';
import {liteLedger} from '../../../lib/lite-server';

async function handle(req:Request){
 try{
  const user=await assertWorkspaceOwner(req);
  return await liteLedger(req,user.email);
 }catch(e){return failure(e)}
}
export {handle as GET,handle as POST};
