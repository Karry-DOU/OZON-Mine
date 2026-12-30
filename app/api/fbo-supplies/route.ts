import {authorize,getStores,reply,failure} from '../../../lib/server';
import {fboSyncStep,fboView} from '../../../lib/fbo-sync';
async function selected(id:unknown){
  const store=(await getStores()).find(s=>s.enabled&&s.id===id);
  if(!store)throw Error('请选择已启用的店铺');
  return store;
}
export async function GET(request:Request){
  try{await authorize(request);const p=new URL(request.url).searchParams;return reply(await fboView(await selected(p.get('id')),p.get('before')||''));}catch(e){return failure(e);}
}
export async function POST(request:Request){
  try{await authorize(request);const body=await request.json() as {id?:string;force?:boolean;source?:string};return reply(await fboSyncStep({...await selected(body.id),requestSource:body.source==='manual'||body.force?'fbo-manual':'fbo-poll'},body.force===true));}catch(e){return failure(e);}
}
