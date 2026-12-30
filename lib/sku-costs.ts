import {amountsFor,estimate,verifyCostChanges,type CostChange,type FeeRecord} from './profit.ts';
import {sheetEstimate,type SheetModel} from './sheet-profit.ts';
import type {PriceRow} from './pricing';
import type {SkuCategoryProduct,SkuCategoryStore} from './sku-categories';

export type CostSource=SkuCategoryStore & {versions?:Record<string,string>;rows:PriceRow[];costs:FeeRecord[];models:SheetModel[]};
export type CostItem=ReturnType<typeof unitCost>;
export type CostEdit=CostChange & {storeId:string;clientId:string;skus:string[]};
export type PastCost={at:string;record:FeeRecord|SheetModel};
export const costKey=(id:string,client:string,offer:string)=>JSON.stringify([id,client,offer]);

export function unitCost(row:PriceRow,record?:FeeRecord,sheet?:SheetModel){
  const model=row.promoCurrency==='RUB'?sheet:undefined;
  const simple=amountsFor(row,record);
  const values=model?.inputs??simple;
  const total=model?sheetEstimate(row.promo,model.inputs).cost:estimate(row.promo,simple).total;
  return {row,record,model,mode:model?'sheet' as const:'simple' as const,
    currency:model?'CNY':row.promoCurrency,purchase:values.purchase,packing:values.packing,inbound:values.inbound,
    total:total!=null&&Number.isFinite(total)?total:null};
}
export function indexCosts(stores:CostSource[]){
  const index=new Map<string,CostItem>();
  for(const s of stores){
    const fees=new Map(s.costs.map(c=>[c.offer,c])),models=new Map(s.models.map(c=>[c.offer,c]));
    for(const row of s.rows)index.set(costKey(s.id,s.clientId,row.offer),unitCost(row,fees.get(row.offer),models.get(row.offer)));
  }
  return index;
}
export function offerSkus(products:SkuCategoryProduct[]){
  const ids=new Map<string,string[]>();
  for(const p of products){
    if(p.cataloged===false||!p.offer)continue;
    const k=costKey(p.storeId,p.clientId,p.offer);
    if(!ids.has(k))ids.set(k,[]);
    ids.get(k)!.push(p.sku);
  }
  return ids;
}
export function validateCostBatch(raw:unknown,stores:CostSource[],products:SkuCategoryProduct[]){
  if(!Array.isArray(raw)||!raw.length||raw.length>1000)throw Error('每次请选择 1 至 1000 个货号');
  const skus=offerSkus(products);
  const grouped=new Map<CostSource,CostEdit[]>();
  for(const item of raw){
    const store=stores.find(s=>s.id===item?.storeId&&s.clientId===item?.clientId);
    if(!store)throw Error('店铺已变更或停用，请刷新');
    const active=skus.get(costKey(store.id,store.clientId,item.offer));
    if(!active||!Array.isArray(item.skus)||active.length!==item.skus.length||active.some(sku=>!item.skus.includes(sku)))
      throw Error('SKU 与货号的关联已变更或选择不完整，请刷新并核对');
    if(!grouped.has(store))grouped.set(store,[]);
    grouped.get(store)!.push(item);
  }
  return [...grouped].flatMap(([store,items])=>{
    const edits=verifyCostChanges(items,store.rows,new Set(store.models.map(m=>m.offer)));
    return edits.map(({mode,offer,currency,changes})=>{
      const key=store.clientId+':'+encodeURIComponent(offer);
      if(mode==='simple'&&store.costs.some(c=>c.offer===offer&&c.currency!==currency))
        throw Error(offer+' 已有费用的币种不同，请先核对简版费用');
      return mode==='sheet'?{key:'sheet-model:'+key,value:{offer,inputs:changes}}
        :{key:'price-cost:'+key,value:{offer,currency,overrides:changes}};
    });
  });
}
