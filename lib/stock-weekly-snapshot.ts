import {defaultZone,localDay} from './operating-day.ts';
import {buildCategoryIndex,resolveSkuCategories,type SkuCategoryData} from './sku-categories.ts';
import type {StockSnapshot} from './inventory-types';
import type {RecordRow} from './lite-master';

export const stockWeekPrefix='stock-weekly-snapshot:';
export type StockStore={id:string;name:string};
type Counts={available:number|null;transit:number|null;requested:number|null};
type Cluster=Counts&{clusterId:string;cluster:string};
export type WeeklyItem=Counts&{sku:string;offer:string;clusters:Cluster[]};
export type WeeklySnapshot={
  storeId:string;storeName:string;weekStart:string;weekEnd:string;
  capturedAt:string;timezone:typeof defaultZone;source:'api-monday-earliest';items:WeeklyItem[];
};
export function shiftDate(day:string,days:number){
  return new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
}
export function monday(day:string){
  return shiftDate(day,-((new Date(day+'T00:00:00Z').getUTCDay()+6)%7));
}
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
const empty=():Counts=>({available:0,transit:0,requested:0});
const quantities=['available','transit','requested'] as const;
function accumulate(target:Counts,row:Partial<Counts>){
  for(const field of quantities){
    const n=count(row[field]),before=target[field];
    target[field]=n===null||before===null?null:before+n;
  }
}

// Both inventory writers validate warehouse identities before publishing. Never
// infer a missing quantity from another field, or collapse different source SKUs.
export function normalizeStock(snapshot:StockSnapshot,lookup?:(offer:string)=>string|undefined):WeeklyItem[]{
  if(!snapshot?.items?.length||!Number.isFinite(Date.parse(snapshot.at)))return [];
  const items=new Map<string,WeeklyItem>(),clusters=new Map<string,Cluster>();
  for(const row of snapshot.items){
    const offer=row.offer,sku=String(row.sku||lookup?.(offer)||'');
    if(!sku.trim()||!offer?.trim()||count(row.available)===null)return [];
    const item=items.get(sku)??{sku,offer,...empty(),clusters:[] as Cluster[]};
    if(item.offer!==offer)return [];
    const key=JSON.stringify([sku,row.clusterId||row.cluster]);
    let group=clusters.get(key);
    if(!group){
      group={clusterId:row.clusterId,cluster:row.cluster,...empty()};
      clusters.set(key,group);item.clusters.push(group);
    }
    accumulate(item,row);accumulate(group,row);items.set(sku,item);
  }
  return [...items.values()];
}

type Insert=(key:string,value:WeeklySnapshot,previous:null)=>Promise<boolean>;
export async function freezeStockWeek(store:StockStore,snapshot:StockSnapshot,compareState:Insert){
  if(!Number.isFinite(Date.parse(snapshot.at)))return false;
  const day=localDay(new Date(snapshot.at),defaultZone);
  if(monday(day)!==day)return false;
  const items=normalizeStock(snapshot);
  if(!items.length)return false;
  const weekStart=shiftDate(day,-7);
  const frozen:WeeklySnapshot={storeId:store.id,storeName:store.name,weekStart,weekEnd:shiftDate(day,-1),
    capturedAt:snapshot.at,timezone:defaultZone,source:'api-monday-earliest',items};
  return compareState(stockWeekPrefix+store.id+':'+weekStart,frozen,null);
}

export const metricKeys=['available','transit','requested','totalValue','availableValue','transitValue','requestedValue'] as const;
export type Metric=typeof metricKeys[number];
export type Metrics=Record<Metric,number|null>;
type Change={delta:Metrics};
export type SkuStock=WeeklyItem&Metrics&Change&{
  storeId:string;storeName:string;categoryId:string|null;category:string;unitCost:number|null;name:string;
};
export type CategoryStock=Metrics&Change&{
  id:string|null;name:string;share:number|null;missingCostSkus:number;items:SkuStock[];
};
type Capture={storeId:string;storeName:string;capturedAt:string;stale:boolean};
export type StockPeriod=Metrics&Change&{
  live:boolean;weekStart:string;weekEnd:string;capturedAt:string|null;captures:Capture[];
  missingStores:string[];missingCostSkus:number;categories:CategoryStock[];incompleteItems:number;
};
export type StockComparison={
  timezone:string;stores:StockStore[];categories:{id:string|null;name:string}[];periods:StockPeriod[];
};
const cents=(n:number)=>Math.round(n*100);
const unknown=():Metrics=>({available:null,transit:null,requested:null,totalValue:null,
  availableValue:null,transitValue:null,requestedValue:null});
function sum(rows:Metrics[],complete=true):Metrics{
  const result=unknown();
  if(!complete||!rows.length)return result;
  for(const k of metricKeys){
    let n:number|null=0;
    for(const r of rows){
      if(r[k]===null){n=null;break}
      n+=cents(r[k]);
    }
    result[k]=n===null?null:n/100;
  }
  return result;
}
export function stockDelta(now:Metrics,before?:Metrics){
  const delta=unknown();
  if(before)for(const k of metricKeys){
    const a=now[k],b=before[k];
    if(a!==null&&b!==null)delta[k]=(cents(a)-cents(b))/100;
  }
  return delta;
}
function values(item:Counts,cost:number|null):Metrics{
  const value=(n:number|null)=>n===null||cost===null?null:cents(cost)*n/100;
  const {available,transit,requested}=item;
  return {available,transit,requested,availableValue:value(available),transitValue:value(transit),
    requestedValue:value(requested),totalValue:available===null||transit===null||requested===null?null:value(available+transit+requested)};
}
const keyOf=(id:string,sku:string)=>JSON.stringify([id,sku]);
const missingCosts=(items:SkuStock[])=>items.filter(r=>r.unitCost===null).length;
function costIndex(rows:RecordRow[]){
  const bySku=new Map<string,RecordRow['cells'][]>();
  for(const {tab,cells:c} of rows){
    if(tab!=='产品参数')continue;
    const key=keyOf(String(c[0]),String(c[1])),list=bySku.get(key)??[];
    list.push(c);bySku.set(key,list);
  }
  for(const list of bySku.values())list.sort((a,b)=>String(b[2]).localeCompare(String(a[2])));
  return (key:string,day:string,master?:number|null)=>{
    const list=bySku.get(key);
    if(!list)return typeof master==='number'&&Number.isFinite(master)&&master>=0?cents(master)/100:null;
    const c=list.find(v=>String(v[2])<=day);
    if(!c||c.length<11||c.slice(8,11).some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0))return null;
    return (cents(Number(c[8]))+cents(Number(c[9]))+cents(Number(c[10])))/100;
  };
}

export type StockInput={
  stores:StockStore[];catalog:SkuCategoryData;history:WeeklySnapshot[];current:Map<string,StockSnapshot>;
  today:string;weeks:4|8|'all';costRows?:RecordRow[];categoryId?:string|null;firstWeek?:string;
};
export function compareStock(input:StockInput):StockComparison{
  const {stores,catalog,history,current,today,weeks}=input;
  const thisWeek=monday(today),index=buildCategoryIndex(catalog),cost=costIndex(input.costRows??[]);
  const products=new Map(catalog.products.map(p=>[keyOf(p.storeId,p.sku),p]));
  const offers=new Map<string,string|null>();
  for(const p of catalog.products){
    const key=keyOf(p.storeId,p.offer);
    if(p.offer)offers.set(key,offers.has(key)&&offers.get(key)!==p.sku?null:p.sku);
  }
  const frozen=new Map(history.map(s=>[keyOf(s.storeId,s.weekStart),s]));
  const first=input.firstWeek??history.map(s=>s.weekStart).sort()[0]??thisWeek;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(first)||first>thisWeek||monday(first)!==first){
    throw Error('库存冻结周起始日期异常，无法比较');
  }
  // Read one extra week for the leftmost delta. Empty weeks stay visible as gaps.
  const floor=weeks==='all'?first:shiftDate(thisWeek,-7*(weeks+1));
  const periods:StockPeriod[]=[];
  const labels=new Map<string|null,string>();
  let prevGroups=new Map<string|null,CategoryStock>(),prevItems=new Map<string,SkuStock>();
  for(let start=first>floor?first:floor;start<=thisWeek;start=shiftDate(start,7)){
    const live=start===thisWeek,weekEnd=shiftDate(start,6);
    const captures:Capture[]=[],missingStores:string[]=[],groups=new Map<string|null,SkuStock[]>();
    const nowItems=new Map<string,SkuStock>();
    for(const store of stores){
      const snap=frozen.get(keyOf(store.id,start)),raw=current.get(store.id);
      const items=live?(raw?normalizeStock(raw,offer=>offers.get(keyOf(store.id,offer))??undefined):[]):snap?.items;
      const capturedAt=live?raw?.at:snap?.capturedAt;
      if(!items?.length||!capturedAt){missingStores.push(store.name);continue}
      captures.push({storeId:store.id,storeName:store.name,capturedAt,stale:live&&localDay(new Date(capturedAt),defaultZone)<today});
      for(const row of items){
        const {id,name}=resolveSkuCategories(index,store.id,row.offer,row.sku)[0];
        labels.set(id,name);
        const key=keyOf(store.id,row.sku),p=products.get(key);
        const unitCost=cost(key,live?today:weekEnd,p?.master?.total);
        const metrics=values(row,unitCost);
        const item={...row,...metrics,unitCost,storeId:store.id,storeName:store.name,name:p?.name||'',
          categoryId:id,category:name,delta:stockDelta(metrics,prevItems.get(key))};
        const group=groups.get(id)??[];
        group.push(item);groups.set(id,group);nowItems.set(key,item);
      }
    }
    const complete=!missingStores.length;
    const total=sum([...nowItems.values()],complete).totalValue;
    const categories:CategoryStock[]=[];
    for(const [id,items] of groups){
      if(input.categoryId!==undefined&&input.categoryId!==id)continue;
      const metrics=sum(items,complete);
      const share=total!==null&&total>0&&metrics.totalValue!==null?metrics.totalValue/total:null;
      categories.push({id,name:labels.get(id)!,items,share,missingCostSkus:missingCosts(items),...metrics,
        delta:stockDelta(metrics,prevGroups.get(id))});
    }
    const filtered=categories.flatMap(c=>c.items),metrics=sum(filtered,complete);
    periods.push({weekStart:start,weekEnd,live,missingStores,captures,categories,
      capturedAt:captures.map(c=>c.capturedAt).sort().at(-1)??null,
      missingCostSkus:missingCosts(filtered),incompleteItems:filtered.filter(r=>r.transit===null||r.requested===null).length,
      ...metrics,delta:stockDelta(metrics,periods.at(-1))});
    prevItems=nowItems;prevGroups=new Map(categories.map(c=>[c.id,c]));
  }
  return {timezone:defaultZone,stores,categories:[...labels].map(([id,name])=>({id,name})),
    periods:weeks==='all'?periods:periods.slice(-weeks-1)};
}
