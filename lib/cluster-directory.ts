import {clusterLabel} from './cluster-label.ts';

export type DirectoryEntry={id:string;macro:string;name:string};
// Seller API /v1/cluster/list, Russia and CIS. Used until the first successful refresh.
const bootstrap:[number,number,string][]=[
  [170,4051,'Ярославль'],[171,4049,'Саратов'],[174,4072,'Тверь'],[176,4066,'Екатеринбург'],
  [7,4002,'Дальний Восток'],[17,4065,'Краснодар'],[148,4040,'Уфа'],[152,4068,'Омск'],
  [179,4069,'Оренбург'],[2,4007,'Санкт-Петербург и СЗО'],[12,4004,'Калининград'],[150,4042,'Самара'],
  [191,4076,'Невинномысск'],[144,4046,'Тюмень'],[154,4039,'Москва, МО и Дальние регионы'],
  [155,4043,'Красноярск'],[180,4070,'Пермь'],[193,4077,'Махачкала'],[16,4036,'Воронеж'],
  [147,4071,'Ростов'],[149,4041,'Казань'],[151,4067,'Новосибирск'],[111,4016,'Узбекистан'],
  [195,4074,'Алматы'],[196,4075,'Астана'],[107,4015,'Армения'],[109,4001,'Беларусь'],
];
export const initialDirectory:DirectoryEntry[]=bootstrap.map(([id,macro,name])=>({id:String(id),macro:String(macro),name}));
export type DirectorySnapshot={at:number;entries:DirectoryEntry[]};
export async function fetchClusterDirectory(request:(path:string,body:object)=>Promise<{clusters:{macrolocal_cluster_id:unknown;id:unknown;name:unknown}[]}>){
  const entries:DirectoryEntry[]=[];
  for(const type of ['CLUSTER_TYPE_OZON','CLUSTER_TYPE_CIS']){
    const page=await request('/v1/cluster/list',{cluster_type:type});
    if(!Array.isArray(page.clusters))throw Error('Ozon 集群目录格式异常');
    for(const c of page.clusters){
      if(c.macrolocal_cluster_id&&c.id&&typeof c.name==='string'&&c.name.trim())
        entries.push({id:String(c.id),macro:String(c.macrolocal_cluster_id),name:c.name.trim()});
    }
  }
  if(!entries.length)throw Error('Ozon 集群目录暂无有效编号');
  return entries;
}
// A non-unique identifier must never silently select one of two clusters.
function index(map:Map<string,string>,key:string,name:string){
  if(key)map.set(key,!map.has(key)||map.get(key)===name?name:'');
}
export function clusterLinks(entries:DirectoryEntry[],stocks:{clusterId:string;cluster:string}[]){
  const stockIds=new Map<string,string>(),names=new Map<string,string>(),supplyIds=new Map<string,string>();
  const addName=(raw:string,name:string)=>{
    index(names,raw.trim().toLowerCase(),name);
    index(names,clusterLabel(raw),name);
  };
  for(const {clusterId,cluster} of stocks){
    if(!cluster||cluster==='未映射集群')continue;
    index(stockIds,String(clusterId||''),cluster);
    addName(cluster,cluster);
  }
  for(const e of entries){
    const name=stockIds.get(e.id)||names.get(e.name.toLowerCase())||e.name;
    index(supplyIds,e.macro,name);
    index(stockIds,e.id,name);
    addName(e.name,name);
  }
  function planCluster(raw:string){
    const macro=/^集群\s*(\d+)$/.exec(raw.trim());
    if(macro)return supplyIds.get(macro[1])||raw;
    return names.get(raw.trim().toLowerCase())||stockIds.get(raw)||raw;
  }
  return {supplyIds,stockIds,names,planCluster};
}
