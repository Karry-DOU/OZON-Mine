import {authorize,reply,failure} from '../../../lib/server';
import {dashboardData} from '../../../lib/dashboard-data';
export async function GET(request:Request) {try{await authorize(request);return reply(await dashboardData());}catch(e){return failure(e);}}
