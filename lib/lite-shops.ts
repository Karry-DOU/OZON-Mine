import type {SheetRow,WindowData} from './lite-master';

export const storeNameKey=(name:string)=>name.normalize('NFKC').trim().toLowerCase();

export type ShopIssue={line:number;sku:string;name:string;reason:string};
export function matchShops(rows:SheetRow[],stores:WindowData['stores']){
 const lookup=new Map<string,Set<string>>();
 for(const shop of stores){
  if(!shop.bound)continue;
  const key=storeNameKey(shop.name);
  const ids=lookup.get(key)??new Set<string>();
  ids.add(shop.id);lookup.set(key,ids);
 }
 const issues:ShopIssue[]=[];
 const resolved=rows.map(row=>{
  if(row?.tab!=='产品参数'||row.storeName===undefined)return row;
  const name=typeof row.storeName==='string'?row.storeName:'';
  const key=storeNameKey(name);
  const ids=lookup.get(key);
  const id=ids?.size===1?[...ids][0]:null;
  const supplied=row.cells?.[0];
  const reason=!key?'缺少店铺名称':!ids?'未找到已绑定的启用店铺':!id?'多个店铺同名':
   supplied!=null&&supplied!==id?'店铺 ID 与当前绑定不一致':'';
  if(reason){
   issues.push({line:row.line,sku:String(row.cells?.[1]??''),name,reason});
   return row;
  }
  return {...row,cells:[id,...row.cells.slice(1)]};
 });
 return {rows:resolved,issues};
}
