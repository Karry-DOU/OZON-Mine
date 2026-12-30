import {reply,failure} from '../../../lib/server';
import {accountIdentity,permissionsView,changePermission} from '../../../lib/account-permissions-server';
import {PermissionConflict} from '../../../lib/account-permissions';
export async function GET(request:Request){
  try{return reply(await permissionsView(await accountIdentity(request)));}catch(e){return failure(e);}
}
export async function POST(request:Request){
  try{
    const user=await accountIdentity(request);
    const text=await request.text();if(text.length>30000)throw new Error('授权内容过大');
    return reply(await changePermission(user,JSON.parse(text)));
  }catch(e){return e instanceof PermissionConflict?reply({error:e.message,code:'PERMISSION_CONFLICT'},409):failure(e);}
}
