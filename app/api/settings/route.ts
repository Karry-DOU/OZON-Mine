import {assertWorkspaceOwner} from '../../../lib/account-permissions-server';
import {reply,failure,writeState} from '../../../lib/server';
import {validateSettings} from '../../../lib/model';
export async function POST(request:Request) {try{await assertWorkspaceOwner(request);const settings=validateSettings(await request.json());await writeState('settings',settings);return reply({settings});}catch(e){return failure(e);}}
