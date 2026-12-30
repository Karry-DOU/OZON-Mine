import {env} from 'cloudflare:workers';
import {reply,failure,getStores,mergeVersionedFees,versionedRange,readState,stateRange,type Store} from '../../../lib/server';
import {readCategoryData} from '../../../lib/sku-categories-server';
import {validateCostBatch,type CostSource,type PastCost} from '../../../lib/sku-costs';
import {assertWorkspaceOwner} from '../../../lib/account-permissions-server';
import {checkFeeRecords} from '../../../lib/profit';
import {checkModels} from '../../../lib/sheet-profit';
import {ledger} from '../../../lib/sites-reports';
const costId=(s:Store)=>'sites-'+s.id;
import type {PriceRow} from '../../../lib/pricing';
import type {SheetModel} from '../../../lib/sheet-profit';
import type {FeeRecord} from '../../../lib/profit';

async function cached(store:Store):Promise<CostSource>{
  const clientId=store.client_id;
  const [snapshot,costs,models]=await Promise.all([
    readState<{items:{offer:string;price:number|null;promo?:number|null;currency?:string}[]}>('ozon-live:v1:'+encodeURIComponent(store.id)+':prices'),
    versionedRange<FeeRecord>('price-cost:'+costId(store)+':'),
    versionedRange<SheetModel>('sheet-model:'+costId(store)+':')
  ]);
  return {id:store.id,clientId,name:store.name,rows:(snapshot?.items??[]).filter(r=>r.offer&&r.currency).map((r):PriceRow=>({offer:r.offer,site:null,base:r.price,promo:r.promo??null,siteCurrency:r.currency!,promoCurrency:r.currency!})),
    costs:costs.map(r=>r.value),models:models.map(r=>r.value),
    versions:Object.fromEntries([...costs,...models].map(r=>[r.key,r.updatedAt]))};
}
export async function GET(request:Request){
  try{
    await assertWorkspaceOwner(request);
    const stores=(await getStores()).filter(s=>s.enabled);
    const p=new URL(request.url).searchParams,offer=p.get('offer');
    if(offer){
      const store=stores.find(s=>s.id===p.get('id')&&s.client_id===p.get('clientId'));
      if(!store)throw Error('店铺已变更或停用');
      const suffix=costId(store)+':'+encodeURIComponent(offer)+':';
      const history=await Promise.all(['price-cost:','sheet-model:'].map(k=>stateRange<PastCost>('cost-archive:'+k+suffix)));
      return reply(history.flat().sort((a,b)=>b.at.localeCompare(a.at)));
    }
    return reply(await Promise.all(stores.map(cached)));
  }catch(error){return failure(error);}
}
export async function POST(request:Request){
  try{
    await assertWorkspaceOwner(request);
    if(!request.headers.get('content-type')?.startsWith('application/json'))return reply({error:'需要 JSON 数据'},415);
    const body=await request.json() as Record<string,unknown>;
    const enabled=(await getStores()).filter(s=>s.enabled);
    if(body.action==='batch'){
      if(!env.DB)throw Error('成本数据库未连接');
      if(!Array.isArray(body.records)||!body.records.length||body.records.length>1000)throw Error('每次请选择 1 至 1000 个货号');
      const ids=new Set(body.records.map((r:{storeId?:string})=>r?.storeId));
      const stores=enabled.filter(s=>ids.has(s.id));
      const [sources,category]=await Promise.all([Promise.all(stores.map(cached)),
        readCategoryData(env.DB,stores.map(s=>({id:s.id,clientId:s.client_id,name:s.name})),(await ledger()).meta['/preview-products'])]);
      const scoped=sources.map(s=>({...s,clientId:'sites-'+s.id}));
      for(const item of body.records){
        if(!sources.some(s=>s.id===item?.storeId&&s.clientId===item.clientId))throw Error('店铺信息已变更，请刷新');
        item.clientId='sites-'+item.storeId;
      }
      const entries=validateCostBatch(body.records,scoped,category.products.map(p=>({...p,clientId:'sites-'+p.storeId})));
      await mergeVersionedFees(entries,body.versions);
      return reply({count:entries.length});
    }
    const store=enabled.find(s=>s.id===body.id&&s.client_id===body.clientId);
    if(!store)throw Error('店铺已变更或停用');
    const {rows}=await cached(store);
    if(body.action==='models'){
      const models=checkModels(body.records,rows);
      await mergeVersionedFees(models.map(value=>({key:'sheet-model:'+costId(store)+':'+encodeURIComponent(value.offer),value})),body.versions,true);
      return reply({count:models.length});
    }
    if(body.action==='costs'){
      const fees=checkFeeRecords(body.records,rows);
      await mergeVersionedFees(fees.map(value=>({key:'price-cost:'+costId(store)+':'+encodeURIComponent(value.offer),value})),body.versions);
      return reply({count:fees.length});
    }
    throw Error('操作无效');
  }catch(error){return failure(error);}
}
