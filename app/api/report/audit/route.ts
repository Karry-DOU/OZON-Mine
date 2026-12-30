import {authorize,failure} from '../../../../lib/server';
export async function GET(req:Request){
 try{await authorize(req);return new Response('母版文件保留在本机',{status:404})}catch(e){return failure(e)}
}
