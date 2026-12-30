import {categoryName, skuCategoryProductKey, type SkuCategory, type SkuCategoryData, type SkuCategoryProduct, type SkuCategoryStore} from './sku-categories.ts';

const revisionKey = 'sku-category-revision';
const currentRevision = 'COALESCE((SELECT CAST(value AS INTEGER) FROM monitor_state WHERE key=?),0)';

type KnownProduct = Pick<SkuCategoryProduct,'storeId'|'clientId'|'sku'|'offer'|'name'|'categoryId'>;
type CatalogItem = Pick<KnownProduct,'storeId'|'clientId'|'sku'|'offer'|'name'>;

export class CategoryConflict extends Error {}

export type MasterProduct=NonNullable<SkuCategoryProduct['master']>&{shop:string;sku:string};
export function attachMaster(products:Map<string,SkuCategoryProduct>,stores:SkuCategoryStore[],master:MasterProduct[]){
  const seen=new Set<string>();
  for(const row of master){
    const candidates=stores.filter(s=>s.name===row.shop);
    if(candidates.length!==1)continue;
    const {id:storeId,clientId}=candidates[0],sku=String(row.sku);
    const key=skuCategoryProductKey(storeId,clientId,sku);
    if(seen.has(key))throw new Error('运营档案中同一店铺的 SKU 重复');
    seen.add(key);
    const old=products.get(key);
    products.set(key,{
      storeId,clientId,sku,storeName:row.shop,
      offer:(old?.cataloged?old.offer:row.offer)||old?.offer||row.offer||'',name:old?.name||row.name||'',
      categoryId:old?.categoryId??null,cataloged:old?.cataloged??false,
      master:row
    });
  }
}
export async function readCategoryData(db:D1Database, stores:SkuCategoryStore[],master:MasterProduct[]=[]):Promise<SkuCategoryData> {
  // Read all datasets in one local D1 snapshot. The existing catalog already includes
  // each FBO/FBS source SKU, even when several share the seller's offer.
  const scope = JSON.stringify(stores.map(s => [s.id,s.clientId]));
  const storeScope = `WITH scope AS (
    SELECT value->>0 AS store_id,value->>1 AS client_id FROM json_each(?)
  )`;
  const [version,categories,catalog,members,supplies] = await db.batch([
    db.prepare('SELECT '+currentRevision+' AS revision').bind(revisionKey),
    db.prepare(`SELECT c.id,c.name,COUNT(p.sku) AS count
      FROM sku_category c LEFT JOIN sku_category_product p ON p.category_id=c.id
      GROUP BY c.id ORDER BY c.name_key,c.id`),
    db.prepare(`${storeScope} SELECT s.store_id AS storeId,s.client_id AS clientId,
      CAST(j.value->>'$.sku' AS TEXT) AS sku, COALESCE(j.value->>'$.offer','') AS offer,
      COALESCE(j.value->>'$.name','') AS name
      FROM scope s JOIN monitor_state m ON m.key=COALESCE(
        (SELECT key FROM monitor_state WHERE key='catalog:'||s.store_id),
        'ozon-live:v1:'||s.store_id||':products')
      JOIN json_each(m.value,'$.items') j WHERE j.value->>'$.sku' IS NOT NULL
      AND (m.value->>'$.clientId' IS NULL OR m.value->>'$.clientId'=s.client_id)`).bind(scope),
    db.prepare(`${storeScope} SELECT p.store_id AS storeId,p.client_id AS clientId,
      p.sku,p.offer,p.name,p.category_id AS categoryId
      FROM scope s JOIN sku_category_product p ON p.store_id=s.store_id AND p.client_id=s.client_id`).bind(scope),
    db.prepare(`${storeScope}, live AS (
      SELECT s.*, 'fbo-orders:'||s.client_id||':'||(m.value->>'$.run')||':' AS prefix
      FROM scope s JOIN monitor_state m ON m.key='fbo-live:'||s.client_id
    ) SELECT l.store_id AS storeId,l.client_id AS clientId,
      CAST(j.value->>'$.sku' AS TEXT) AS sku,
      CASE WHEN COUNT(DISTINCT NULLIF(j.value->>'$.offer',''))=1 THEN MAX(j.value->>'$.offer') ELSE '' END AS offer
      FROM live l JOIN monitor_state m ON m.key>=l.prefix AND m.key<l.prefix||char(65535)
      JOIN json_each(m.value,'$.items') bundles JOIN json_each(bundles.value) j
      WHERE j.value->>'$.sku' IS NOT NULL GROUP BY storeId,clientId,sku`).bind(scope),
  ]);
  const names = new Map(stores.map(s => [s.id,s.name]));
  const products = new Map<string,SkuCategoryProduct>();
  for (const p of supplies.results as Omit<CatalogItem,'name'>[]) {
    if (p.sku) products.set(skuCategoryProductKey(p.storeId,p.clientId,p.sku),{
      ...p,storeName:names.get(p.storeId)!,name:'',categoryId:null,cataloged:false});
  }
  for (const p of members.results as KnownProduct[]) {
    const key = skuCategoryProductKey(p.storeId,p.clientId,p.sku);
    products.set(key,{...p,offer:p.offer || products.get(key)?.offer || '',storeName:names.get(p.storeId)!,cataloged:false});
  }
  const bySku=new Map(master.map(p=>[String(p.sku),p]));
  for (const p of catalog.results as CatalogItem[]) {
    if (!p.sku) continue;
    const registered=bySku.get(String(p.sku));
    if(registered&&registered.shop!==names.get(p.storeId))continue;
    const key = skuCategoryProductKey(p.storeId,p.clientId,p.sku);
    const previous = products.get(key);
    products.set(key,{...p,storeName:names.get(p.storeId)!,cataloged:true,categoryId:previous?.categoryId ?? null});
  }
  attachMaster(products,stores,master);
  return {revision:(version.results as {revision:number}[])[0].revision, categories:categories.results as SkuCategory[],
    products:Array.from(products.values()), stores};
}

// The returns API is paged directly from Ozon, so an old SKU can be absent from
// the current catalog. Remember only the product identifiers on an observed page.
export async function rememberReturnProducts(db:D1Database,storeId:string,clientId:string,rows:{sku:string;offer:string;productName?:string}[]) {
  const unique = new Map(rows.filter(p => p.sku).map(p => [p.sku,[p.sku,p.offer,p.productName || '']]));
  if (!unique.size) return;
  await db.prepare(`INSERT INTO sku_category_product(store_id,client_id,sku,offer,name,category_id)
    SELECT ?,?,value->>0,value->>1,value->>2,NULL FROM json_each(?) WHERE 1
    ON CONFLICT(store_id,client_id,sku) DO UPDATE
    SET offer=COALESCE(NULLIF(offer,''),excluded.offer),name=COALESCE(NULLIF(name,''),excluded.name)
    WHERE (offer='' AND excluded.offer<>'') OR (name='' AND excluded.name<>'')`)
    .bind(storeId,clientId,JSON.stringify(Array.from(unique.values()))).run();
}

function assignmentProducts(data:SkuCategoryData, items:unknown) {
  if (!Array.isArray(items) || !items.length) throw new Error('请先勾选商品');
  const available = new Map(data.products.map(p => [skuCategoryProductKey(p.storeId,p.clientId,p.sku),p]));
  const chosen = new Map<string,SkuCategoryProduct>();
  for (const item of items) {
    if (!item || typeof item !== 'object' || typeof item.clientId!=='string'||![item.storeId,item.sku].every(v => typeof v === 'string' && v))
      throw new Error('店铺或 SKU 标识不完整');
    const key = skuCategoryProductKey(item.storeId,item.clientId,item.sku);
    const product = available.get(key);
    if (!product) throw new CategoryConflict('商品目录或店铺已变化，请刷新后重新选择');
    chosen.set(key,product);
  }
  return Array.from(chosen.values());
}

export async function changeCategories(db:D1Database, stores:SkuCategoryStore[], input:unknown,master:MasterProduct[]=[]):Promise<SkuCategoryData> {
  if (!input || typeof input !== 'object') throw new Error('分类操作无效');
  const body = input as Record<string,unknown>;
  const data = await readCategoryData(db,stores,master);
  const category = data.categories.find(c => c.id === body.categoryId);
  const writes:D1PreparedStatement[] = [];
  if (body.action === 'create' || body.action === 'rename') {
    const {name,nameKey} = categoryName(body.name);
    if (body.action === 'create') {
      writes.push(db.prepare('INSERT INTO sku_category(id,name,name_key) VALUES(?,?,?)').bind(crypto.randomUUID(),name,nameKey));
    } else {
      if (!category) throw new CategoryConflict('分类已不存在，请刷新后重试');
      writes.push(db.prepare('UPDATE sku_category SET name=?,name_key=? WHERE id=?').bind(name,nameKey,category.id));
    }
  } else if (body.action === 'delete') {
    if (!category || body.revision !== data.revision || body.expectedCount !== category.count)
      throw new CategoryConflict('分类或影响数量已变化，请刷新后重新确认删除');
    // Check the preview again inside the write transaction. Foreign keys clear only
    // category_id and leave every product row in place.
    writes.push(db.prepare(`DELETE FROM sku_category WHERE id=? AND ${currentRevision}=?
      AND (SELECT COUNT(*) FROM sku_category_product WHERE category_id=?)=?`)
      .bind(category.id,revisionKey,data.revision,category.id,category.count));
  } else if (body.action === 'assign') {
    if (body.categoryId !== null && !category) throw new CategoryConflict('目标分类已不存在，请重新选择');
    const products = assignmentProducts(data,body.items);
    const categoryId = category?.id ?? null;
    // D1 batches commit atomically. One JSON parameter per chunk keeps the variable
    // and statement-size limits independent of the user's selection count.
    for (let i=0;i<products.length;i+=150) {
      const rows = products.slice(i,i+150).map(p => [p.storeId,p.clientId,p.sku,p.offer,p.name]);
      writes.push(db.prepare(`INSERT INTO sku_category_product(store_id,client_id,sku,offer,name,category_id)
        SELECT value->>0,value->>1,value->>2,value->>3,value->>4,? FROM json_each(?) WHERE 1
        ON CONFLICT(store_id,client_id,sku) DO UPDATE
        SET offer=excluded.offer,name=excluded.name,category_id=excluded.category_id`)
        .bind(categoryId,JSON.stringify(rows)));
    }
  } else {
    throw new Error('分类操作无效');
  }
  writes.push(db.prepare(`INSERT INTO monitor_state(key,value,updated_at)
    SELECT ?,'1',? WHERE changes()>0
    ON CONFLICT(key) DO UPDATE SET value=CAST(CAST(value AS INTEGER)+1 AS TEXT),updated_at=excluded.updated_at`)
    .bind(revisionKey,new Date().toISOString()));
  let result:D1Result[];
  try {
    result = await db.batch(writes);
  } catch (error) {
    const message = String(error);
    if (/UNIQUE constraint failed: sku_category\.name_key/i.test(message)) throw new CategoryConflict('该分类名称已存在');
    if (/FOREIGN KEY constraint failed/i.test(message)) throw new CategoryConflict('目标分类已变化，请刷新后再次提交');
    throw error;
  }
  if (!result[0].meta.changes) throw new CategoryConflict('分类已变化，请刷新后重新确认');
  return readCategoryData(db,stores,master);
}
