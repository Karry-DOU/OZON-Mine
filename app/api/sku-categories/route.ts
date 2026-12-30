import {ledger} from '../../../lib/sites-reports';
import {env} from 'cloudflare:workers';
import {deliveryKey,deliveryPrefix,validMinimum,type DeliveryRule} from '../../../lib/delivery-minimum';
import {writeState,removeState,stateRange,authorize, failure, getStores, reply} from '../../../lib/server';
import {type MasterProduct,CategoryConflict, changeCategories, readCategoryData} from '../../../lib/sku-categories-server';

function database() {
  if (!env.DB) throw new Error('货号分类数据库未连接');
  return env.DB;
}

async function categoryStores() {
  return (await getStores()).map(s => ({id:s.id,name:s.name,clientId:s.client_id}));
}

async function readMaster(request:Request){
  return (await ledger()).meta['/preview-products'] as MasterProduct[];
}
export async function GET(request:Request) {
  try {
    await authorize(request);
    const master=await readMaster(request);
    if(new URL(request.url).searchParams.has('delivery')){
      if(!master)return reply({error:'需要运营管理员权限'},403);
      const catalog=await readCategoryData(database(),await categoryStores(),master);
      const rules=new Map((await stateRange<DeliveryRule>(deliveryPrefix)).map(r=>[deliveryKey(r),r.minimum]));
      return reply(catalog.products.filter(p=>p.offer?.trim()).map(({storeId,clientId,storeName,sku,name,offer})=>({
        storeId,clientId,storeName,sku,name,offer,minimum:rules.get(deliveryKey({storeId,clientId,offer}))??null
      })));
    }
    return reply(await readCategoryData(database(),await categoryStores(),master??[]));
  } catch (error) { return failure(error); }
}

import {assertWorkspaceOwner} from '../../../lib/account-permissions-server';
export async function POST(request:Request) {
  try {
    await assertWorkspaceOwner(request);
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return reply({error:'请求格式无效'},415);
    if(request.headers.get('origin')!==new URL(request.url).origin)return reply({error:'来源不正确'},403);
    const master=await readMaster(request);
    if(!master)return reply({error:'请先登录运营副本'},403);
    const body=await request.json() as Record<string,unknown>;
    const stores=await categoryStores();
    if(body?.action==='delivery-minimum'){
      if(!validMinimum(body.minimum))return reply({error:'请输入 1 至 1000000 的整数或留空'},400);
      const {products}=await readCategoryData(database(),stores,master);
      const product=products.find(p=>p.storeId===body.storeId&&p.clientId===body.clientId&&p.sku===body.sku&&p.offer===body.offer&&p.offer?.trim());
      if(!product)return reply({error:'商品档案已变化，请重新打开'},409);
      const {storeId,clientId,offer}=product,key=deliveryKey(product);
      if(body.minimum===null)await removeState(key);
      else await writeState(key,{storeId,clientId,offer,minimum:body.minimum});
      return reply({ok:true});
    }
    return reply(await changeCategories(database(),stores,body,master));
  } catch (error) {
    return error instanceof CategoryConflict ? reply({error:error.message},409) : failure(error);
  }
}


