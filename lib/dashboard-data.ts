import type {StockSnapshot,SalesSnapshot,Health,Advice,InventorySource,InventoryRow,Daily,IdleTask,StoreStatus} from './inventory-types';
import {deliveryKey,deliveryPrefix,withMinimum,type DeliveryRule} from './delivery-minimum';
import { getStores, settingsSnapshot, readState, safeStore, stateRange, publishedSupplies } from './server';
import {projectPlanStatuses} from './plan-status';
import {storeStatusControls} from './plan-status-server';
import {clusterLinks,initialDirectory,type DirectorySnapshot} from './cluster-directory';
import type {SyncedOrder} from './fbo-sync';
import {adviceKey,dueParts} from './workbench-sync';
import {reportingPeriod} from './operating-day';
import { windows } from './model';
import { DailySnapshot, Plan, estimateDemand, forecastIssue, forecastSources, projectInventory, moscowDay, pending } from './replenishment';
import {applyStop,type StopPolicy} from './operations';
import {idleDefaults,idleWindow,salesCoverage,inactivityFor,coveredDaily,type IdleRules,type SalesWindow} from './inactivity';
import {aggregateOffers,ALL_CLUSTERS} from './scope';
export async function dashboardData(ops:Record<string,StockSnapshot>={}) {
  const [stores,{settings,settingsUpdatedAt},localPlans,stopped,savedIdleRules]=await Promise.all([getStores(),settingsSnapshot(),stateRange<Plan>('plan:'),stateRange<StopPolicy>('stop:'),readState<IdleRules>('idle-rules')]); const range=windows(settings);
  const minimums=new Map((await stateRange<DeliveryRule>(deliveryPrefix)).map(r=>[deliveryKey(r),r.minimum]));
  const storeIds=new Set(stores.map(s=>s.id));
  const plans=localPlans.filter(p=>!storeIds.has(p.storeId)),visibleLocalPlans=[...plans];
  const idleRules=savedIdleRules||idleDefaults,idleTasks:IdleTask[]=[],today=moscowDay();
  const start=moscowDay(new Date(range.recent.start)),end=moscowDay(new Date(range.recent.end));
  const rows:InventoryRow[]=[], aggregatedRows:InventoryRow[]=[], statuses:StoreStatus[]=[], daily:Daily[]=[];
  for(const store of stores) {
    const adviceDay=reportingPeriod(new Date(),store.timezone).day;
    const [localStock,currentRecent,currentComparison,health,snapshots,orders,directory,advice,controls]=await Promise.all([
      readState<StockSnapshot>('inventory:'+store.id),
      readState<SalesSnapshot>('sales:'+store.id+':'+range.recent.start+':'+range.recent.end),
      readState<SalesSnapshot>('sales:'+store.id+':'+range.comparison.start+':'+range.comparison.end),
      readState<Health>('health:'+store.id),
      stateRange<DailySnapshot>('snapshot:'+store.id+':',start,end),
      store.enabled?publishedSupplies<SyncedOrder>(store.client_id):[],
      store.enabled?readState<DirectorySnapshot>('fbo-clusters:'+store.client_id):null,
      store.enabled?readState<Advice>(adviceKey(store,adviceDay)):null,
      storeStatusControls(store),
    ]);
    // Never sum two feeds from different collection times.
    const saved=Object.hasOwn(ops,store.name)&&stores.filter(s=>s.name===store.name).length===1?ops[store.name]:null;
    const stock=saved&&(!localStock||Date.parse(saved.at)>=Date.parse(localStock.at))?saved:localStock;
    // On a day rollover the new window has its own key. Keep the last complete,
    // equal-length snapshot visible, with its actual dates, while a refresh fails.
    async function fallback(part:'recent'|'comparison',current:SalesSnapshot|null){
      const w=health?.[`${part}LastWindow`];
      if(current||!w||Date.parse(w.end)-Date.parse(w.start)!==settings.days*86400000)return current;
      return readState<SalesSnapshot>('sales:'+store.id+':'+w.start+':'+w.end);
    }
    const [recent,comparison]=await Promise.all([fallback('recent',currentRecent),fallback('comparison',currentComparison)]);
    const priorWindows=[!currentRecent&&recent&&{label:'近期',...recent.window},!currentComparison&&comparison&&{label:'同期',...comparison.window}].filter(w=>!!w);
    const stale=!stock || !Number.isFinite(Date.parse(stock.at)) || Date.now()-new Date(stock.at).getTime()>Math.max(settings.refresh*3000,300000);
    const links=clusterLinks(directory?.entries??initialDirectory,stock?.items||[]);
    const autoParts=dueParts(store,range,health,adviceDay,{inventory:!!stock,recent:!!currentRecent,comparison:!!currentComparison,advice:!!advice});
    statuses.push({...safeStore(store),autoParts,advice,adviceDay,priorWindows,supplyClusters:Object.fromEntries(links.supplyIds),at:stock?.at||null,salesAt:recent?.at||null,comparisonAt:comparison?.at||null,stale,health:health||{}});
    const rawLocal=localPlans.filter(p=>p.storeId===store.id);
    const storeLocal=rawLocal.map(p=>({...p,cluster:links.planCluster(p.cluster)}));
    const projected=projectPlanStatuses(store,orders,storeLocal,links.supplyIds,controls);
    const storePlans=projected.plans;
    visibleLocalPlans.push(...projected.localPlans.map((p,i)=>({...p,cluster:rawLocal[i].cluster})));
    plans.push(...storePlans);
    if(!store.enabled) continue;
    const resolveSalesCluster=(c:string)=>links.stockIds.get(c)||links.names.get(c.trim().toLowerCase());
    const clusterName=(c:string)=>resolveSalesCluster(c)||c;
    const idleHistory=await Promise.all([0,30,60].map(async offset=>{
      const [data,error]=await Promise.all([readState<SalesWindow>('idle:'+store.id+':'+offset),readState<{window:SalesWindow['window'];message:string}>('idle-error:'+store.id+':'+offset)]);
      const window=idleWindow(offset,today),matches=data?.window?.start===window.start&&data?.window?.end===window.end;
      const failed=error?.window?.start===window.start&&error?.window?.end===window.end;
      const needsSync=!matches||failed||Date.now()-Date.parse(data?.at||'')>86400000;
      idleTasks.push({storeId:store.id,store:store.name,offset,needsSync,at:matches?data?.at:null,error:failed?error.message:null});
      return failed?null:data;
    }));
    const coverage=salesCoverage([...idleHistory,health?.recentError?null:recent],resolveSalesCluster);
    const aggregateCoverage=salesCoverage([...idleHistory,health?.recentError?null:recent],()=>ALL_CLUSTERS);
    const grouped=new Map<string,InventorySource>();
    const ensure=(offer:string,cluster:string,name:string)=>{
      const key=JSON.stringify([offer,cluster]);
      if(!grouped.has(key)) grouped.set(key,{id:JSON.stringify([store.id,cluster,offer]),storeId:store.id,store:store.name,offer,cluster,name,available:null,transit:null,recent:recent?0:null,comparison:comparison?0:null,hasStock:false,stockAt:stock?.at||null});
      return grouped.get(key)!;
    };
    for(const r of stock?.items||[]) {
      const row=ensure(r.offer,links.stockIds.get(r.clusterId)||r.cluster,r.name);
      if(!row.hasStock) { row.available=r.available;row.transit=r.transit;row.hasStock=true; }
      else {row.available=row.available===null||r.available===null?null:row.available+r.available;row.transit=row.transit===null||r.transit===null?null:row.transit+r.transit;}
    }
    for(const [period,data] of [['recent',recent],['comparison',comparison]] as const) {
      for(const r of data?.items||[]) if(r.direction===settings.direction) {
        const cluster=clusterName(r.cluster); const row=ensure(r.offer,cluster,r.name);row[period]=(row[period]??0)+r.quantity;
        daily.push({storeId:store.id,cluster,offer:r.offer,date:r.date,quantity:r.quantity,period});
      }
    }
    // Unknown cluster demand must not be misread as zero demand for all known clusters.
    for(const plan of storePlans)if(pending(plan)>0)ensure(plan.offer,plan.cluster,'');
    const unmapped=new Set<string>();
    const needs=forecastSources(settings.basis);
    const issue=forecastIssue(settings.basis,{
      stale,inventory:!!stock&&!health?.inventoryError,
      recent:!!currentRecent&&!health?.recentError,comparison:!!currentComparison&&!health?.comparisonError,
    });
    for(const data of [needs.recent?recent:null,needs.comparison?comparison:null]) for(const r of data?.items||[]) if(r.direction===settings.direction && clusterName(r.cluster)==='未映射集群') unmapped.add(r.offer);
    const sourceRows=[...grouped.values()];
    for(const row of [...sourceRows.map(r=>({...r,scope:'cluster' as const})),...aggregateOffers(sourceRows)]) {
      const wholeStore=row.scope==='store';
      const rule=wholeStore?settings.rule:settings.clusters[store.id+'|'+row.cluster]||settings.clusters[row.cluster]||settings.rule;
      const missingCluster=!wholeStore&&(row.cluster==='未映射集群'||unmapped.has(row.offer));
      const reason=issue||(missingCluster?'集群未映射':row.available===null?'可售库存未知':'');
      const history=wholeStore?[]:snapshots.flatMap(s=>s.items.filter(o=>o.offer===row.offer&&clusterName(o.cluster)===row.cluster).map(observation=>({date:s.date,observation})));
      const demand=estimateDemand({recent:row.recent,comparison:row.comparison,days:settings.days,basis:settings.basis,direction:settings.direction,enabled:!wholeStore&&settings.correction,start,end,snapshots:history,sales:daily.filter(d=>d.storeId===store.id&&d.offer===row.offer&&(wholeStore||d.cluster===row.cluster)&&d.period==='recent')});
      if(wholeStore)demand.reason='整店货号汇总使用完整周期日均；暂不做断货修正，低可信度建议请复核';
      const rowPlans=storePlans.filter(p=>p.offer===row.offer&&(wholeStore||p.cluster===row.cluster));
      row.plannedInbound=rowPlans.reduce((sum,p)=>sum+pending(p),0);
      const projection=projectInventory(row.available,demand.daily,rule,rowPlans,!reason);
      projection.timeline=projection.timeline.filter(t=>t.day===0||t.incoming>0||t.day===rule.lead||t.day===rule.target||t.date===projection.firstShortage);
      const selectedCoverage=wholeStore?aggregateCoverage:coverage;
      (wholeStore?aggregatedRows:rows).push({...row,plannedInbound:row.plannedInbound,rule,stale,forecastIssue:reason,unmapped:missingCluster,recentDaily:row.recent===null?null:row.recent/settings.days,demand,history,plans:rowPlans,inactivity:{...inactivityFor(row,selectedCoverage,idleRules,!stale&&!health?.inventoryError,today),recentDaily:coveredDaily(row,selectedCoverage,settings.days,today)},...withMinimum(applyStop(projection,stopped.find(p=>p.storeId===store.id&&p.offer===row.offer)),
        wholeStore?undefined:minimums.get(deliveryKey({storeId:store.id,clientId:store.client_id,offer:row.offer})))});
    }
  }
  return {stores:statuses,settings,settingsUpdatedAt,range,rows,aggregatedRows,daily,stopped,localPlans:visibleLocalPlans,inactivity:{rules:idleRules,today,tasks:idleTasks},plans:plans.sort((a,b)=>a.eta.localeCompare(b.eta)),generatedAt:new Date().toISOString(),sources:[{name:'Ozon Seller API',url:'https://docs.ozon.ru/api/seller/',inventory:'/v1/analytics/stocks',sales:'/v3/posting/fbo/list',products:'/v3/product/list → /v3/product/info/list'}]};
}
