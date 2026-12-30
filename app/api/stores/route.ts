import {authorize,reply,failure,getStores,safeStore} from '../../../lib/server';

// Only the authenticated operations registry handles credential mutations.
export async function GET(request: Request) {
  try {
    await authorize(request);
    return reply({stores:(await getStores()).map(safeStore)});
  } catch(error) {return failure(error);}
}
