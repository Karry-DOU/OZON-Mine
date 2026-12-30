import {dailyFx} from '../../../lib/daily-fx';
import {authorize,failure} from '../../../lib/server';
import {report} from '../../../lib/sites-reports';
import {manageShops} from '../../../lib/shop-vault';
const shopRoute=(req:Request)=>new URL(req.url).searchParams.get('path')==='/admin/stores';
export async function GET(req:Request){
 if(shopRoute(req))return manageShops(req);
 if(new URL(req.url).searchParams.get('path')==='/fx')return dailyFx(req);
 try {await authorize(req);return await report(new URL(req.url).searchParams)}catch(e){return failure(e)}
}
export function POST(req:Request){
 if(shopRoute(req))return manageShops(req);
 if(new URL(req.url).searchParams.get('path')==='/fx/apply')return dailyFx(req);
 return Response.json({error:'云端账本为只读，请在本机更新'},{status:403})}
