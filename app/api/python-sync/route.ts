import {ingest} from '../../../lib/sites-reports';
export async function POST(req:Request){
 try{return await ingest(req)}catch{return Response.json({ok:false},{status:500})}
}
