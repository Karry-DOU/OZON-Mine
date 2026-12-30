export type SkuCategory = {id:string; name:string; count:number};
export type SkuCategoryStore = {id:string; name:string; clientId:string};
export type SkuCategoryProduct = {
  storeId:string; storeName:string; clientId:string; sku:string; offer:string; name:string;
  categoryId:string|null; cataloged?:boolean;
  master?:{project:string|null;purchase:number|null;pack:number|null;total:number|null;offer:string;name:string};
};
export type SkuCategoryData = {
  revision:number; categories:SkuCategory[]; products:SkuCategoryProduct[]; stores:SkuCategoryStore[];
};

export type SkuCategoryLabel = {id:string|null; name:string};
export const uncategorized:SkuCategoryLabel = {id:null, name:'未分类'};
export const skuCategoryProductKey = (storeId:string, clientId:string, sku:string) =>
  JSON.stringify([storeId, clientId, sku]);

export function buildCategoryIndex(data:SkuCategoryData) {
  const labels = new Map<string,SkuCategoryLabel>(data.categories.map(({id,name}) => [id,{id,name}]));
  const bySku = new Map<string,SkuCategoryLabel>();
  const byOffer = new Map<string,Map<string|null,SkuCategoryLabel>>();
  for (const product of data.products) {
    const label = (product.categoryId && labels.get(product.categoryId)) || uncategorized;
    bySku.set(JSON.stringify([product.storeId,product.sku]),label);
    // A retired SKU can still be recognized on historical rows by its exact SKU.
    // Its former offer may already have been reused by a different product.
    if (!product.offer || product.cataloged === false) continue;
    const key = JSON.stringify([product.storeId,product.offer]);
    let values = byOffer.get(key);
    if (!values) byOffer.set(key,values = new Map());
    values.set(label.id,label);
  }
  return {bySku, byOffer};
}

export function resolveSkuCategories(index:ReturnType<typeof buildCategoryIndex>, storeId:string, offer:string, sku?:string|null):SkuCategoryLabel[] {
  if (sku) return [index.bySku.get(JSON.stringify([storeId,String(sku)])) || uncategorized];
  const values = offer && index.byOffer.get(JSON.stringify([storeId,offer]));
  return values ? Array.from(values.values()) : [uncategorized];
}

export function categoryName(raw:unknown) {
  if (typeof raw !== 'string') throw new Error('请输入分类名称');
  const name = raw.trim();
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/u.test(name)) throw new Error('分类名称须为 1 至 80 个可显示字符');
  const nameKey = name.normalize('NFKC').toLowerCase();
  if (nameKey === uncategorized.name) throw new Error('“未分类”为系统保留名称');
  return {name,nameKey};
}
