import {authorize,failure,getStores,reply,type Store} from '../../../../lib/server';
import {editablePlanStores,type PlanStoreScope} from '../../../../lib/plan-status-access';
import {setDeduction,changePlanStatus,planStatusHistory,PlanStatusConflict} from '../../../../lib/plan-status-server';

function selectedStore(stores:Store[],storeId:unknown,clientId:unknown){
  return stores.find(s=>s.id===storeId&&s.client_id===clientId);
}
function inScope(scopes:PlanStoreScope[],store:Store){
  return scopes.some(s=>s.storeId===store.id&&s.clientId===store.client_id);
}
function validId(id:unknown):id is string{
  return typeof id==='string'&&id.length>0&&id.length<=4096;
}
function failed(e:unknown){
  return e instanceof PlanStatusConflict?reply({error:e.message},409):failure(e);
}

async function readStatus(request:Request){
  const user=await authorize(request);
  const stores=await getStores();
  const editableStores=await editablePlanStores(user,stores);
  const params=new URL(request.url).searchParams;
  if(!params.size)return reply({viewerEmail:user.email,editableStores});
  const store=selectedStore(stores,params.get('storeId'),params.get('clientId'));
  const id=params.get('id'),before=params.get('before');
  if(!store||!validId(id))return reply({error:'店铺或计划标识无效，请刷新'},400);
  if(before!==null&&(!/^\d+$/.test(before)||!Number.isSafeInteger(Number(before))||Number(before)<1))
    return reply({error:'操作记录分页位置无效'},400);
  const {plan,events,next}=await planStatusHistory(store,id,before===null?undefined:Number(before));
  return reply({viewerEmail:user.email,plan,events,nextCursor:next,canEdit:inScope(editableStores,store)});
}

export async function GET(request:Request){
  const response=await readStatus(request).catch(failed);
  response.headers.set('Cache-Control','private, no-store');
  return response;
}

export async function POST(request:Request){
  try{
    const user=await authorize(request);
    if(request.headers.has('authorization'))return reply({error:'同步凭证不能更改计划状态'},403);
    if(request.headers.get('origin')!==new URL(request.url).origin)return reply({error:'请求来源无效'},403);
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return reply({error:'请求格式无效'},415);
    const stores=await getStores(),scopes=await editablePlanStores(user,stores);
    if(!scopes.length)return reply({error:'当前账号没有补货计划状态编辑权限'},403);
    const body=await request.json() as Record<string,unknown>;
    if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'状态操作无效'},400);
    const store=selectedStore(stores,body.storeId,body.clientId);
    if(!store||!inScope(scopes,store))return reply({error:'当前账号没有该店铺的计划编辑权限'},403);
    if(!validId(body.id)||!Number.isSafeInteger(body.revision)||Number(body.revision)<0)
      return reply({error:'计划或版本无效'},400);
    if(body.action==='deduction'){
      if(typeof body.ignored!=='boolean')return reply({error:'抵扣设置无效'},400);
      return reply(await setDeduction(store,body.id,Number(body.revision),body.ignored));
    }
    if((body.action!=='manual'&&body.action!=='restore')||
       (body.action==='restore'&&body.status!==undefined))
      return reply({error:'计划或状态版本无效，请重新打开计划'},400);
    const plan=await changePlanStatus(store,body.id,body.action,body.status,Number(body.revision),user);
    return reply({plan});
  }catch(e){return failed(e);}
}
