import type {Rule, Settings} from './model';
import type {Observation, Plan, projectInventory, estimateDemand} from './replenishment';
import type {StopPolicy} from './operations';
import type {IdleRules, inactivityFor} from './inactivity';
import type {rankAdvice} from './operating-day';
import type {safeStore} from './server';

export type CatalogItem={sku:string;offer:string;name:string};
export type Catalog={at:number;clientId?:string;items:CatalogItem[]};
export type StockItem={sku?:string;requested?:number|null;offer:string;name:string;clusterId:string;cluster:string;warehouse:string;available:number|null;transit:number|null};
export type StockSnapshot={at:string;items:StockItem[];productCount?:number};
export type SalesLine=CatalogItem&{date:string;direction:string;cluster:string;quantity:number};
export type SalesSnapshot={at:string;fullAt:string;clientId:string;window:{start:string;end:string};items:SalesLine[];count?:number;unmapped?:number};
export type Health={
  [key:`${string}RetryAt`]:number;
  [key:`${string}Error`]:string;
  [key:`${string}Signature`]:string;
  [key:`${string}Endpoint`]:string;
  [key:`${string}LastWindow`]:SalesSnapshot['window'];
  [key:`${string}CheckedAt`|`${string}AttemptAt`|`${string}StartedAt`|`${string}SuccessAt`]:string;
  lastCompleteRange?:Record<'recent'|'comparison',SalesSnapshot['window']>;
};
export type Advice={day:string;first:string;zone:string;at:string;stockAt:string|null;rows:ReturnType<typeof rankAdvice>};
export type StoreStatus=ReturnType<typeof safeStore>&{
  autoParts:string[];advice:Advice|null;adviceDay:string;priorWindows:{label:string;start:string;end:string}[];
  supplyClusters:Record<string,string>;at:string|null;salesAt:string|null;comparisonAt:string|null;stale:boolean;health:Health;
};
export type InventorySource={
  id:string;storeId:string;store:string;offer:string;cluster:string;name:string;sku?:string;skus?:string[];
  available:number|null;transit:number|null;requested?:number|null;recent:number|null;comparison:number|null;
  hasStock:boolean;stockAt:string|null;clusterCount?:number;plannedInbound?:number;
};
export type InventoryRow=InventorySource&ReturnType<typeof projectInventory>&{
  scope:'store'|'cluster';plannedInbound:number;stop:StopPolicy|null;minimum?:number|null;
  rule:Rule;forecastIssue?:string;stale:boolean;unmapped:boolean;recentDaily:number|null;demand:ReturnType<typeof estimateDemand>;
  history:{date:string;observation:Observation}[];plans:Plan[];
  inactivity:ReturnType<typeof inactivityFor>&{recentDaily:number|null};
};
export type Daily={storeId:string;cluster:string;offer:string;date:string;quantity:number;period:string};
export type IdleTask={storeId:string;store:string;offset:number;needsSync:boolean;at?:string|null;error:string|null};
export type DashboardData={
  stores:StoreStatus[];settings:Settings;rows:InventoryRow[];aggregatedRows:InventoryRow[];daily:Daily[];
  plans:Plan[];localPlans:Plan[];stopped:StopPolicy[];generatedAt:string;
  range:Record<'recent'|'comparison',SalesSnapshot['window']>;
  inactivity:{rules:IdleRules;today:string;tasks:IdleTask[]};
};
export type ScopeItem={storeId?:string;store?:string;shop?:string;offer?:string;sku?:string|number;skus?:Iterable<string|number>};
export type ScopeMatch=(row:ScopeItem)=>boolean;
