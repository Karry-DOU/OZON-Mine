import {assertWorkspaceOwner} from '../../../lib/account-permissions-server';
import {reply,failure,writeStateIfUnchanged} from '../../../lib/server';
import {validateSettings} from '../../../lib/model';

export async function POST(request:Request){
  try{
    await assertWorkspaceOwner(request);
    const {expectedUpdatedAt,...input}=await request.json() as Record<string,unknown>;
    const settings=validateSettings(input);
    const updatedAt=await writeStateIfUnchanged('settings',settings,expectedUpdatedAt);
    return reply({settings,updatedAt});
  }catch(error){return failure(error)}
}
