import type {LedgerMeta} from './sites-reports';
import type {RecordRow} from './lite-master';
import type {Store} from './server';

export const liteId='lite';
export const seedKey='lite:v1:source';

// Keep stable store identities, calendar and FX settings. Never carry report rows,
// product costs, credentials or legacy fee mappings into the new source.
export function seedFor(archive:string,meta:LedgerMeta,stores:Store[]){
 const weekday=meta['/period-rule']?.weekday;
 const shops=stores.map(({id,name,enabled,timezone})=>({id,name,enabled,timezone,client_id:'',api_key:''}));
 const directory=meta['/admin/stores'].stores.map(({name,operations,inventory})=>({name,operations,inventory}));
 return {archive,shops,directory,weekday:weekday??0,calendar:meta['/workbench-context']?.bizCalendar,fx:meta['/fx']};
}
export type Seed=ReturnType<typeof seedFor>;
export function liteMeta(seed:Seed|null,rows:RecordRow[],today:string,at:string):LedgerMeta{
 const shops=seed?.shops??[],names=new Map(shops.map(s=>[s.id,s.name]));
 const current=new Map<string,RecordRow['cells']>();
 for(const {tab,cells:c} of rows){
  if(tab!=='产品参数'||String(c[2])>today)continue;
  const k=JSON.stringify(c.slice(0,2)),prior=current.get(k);
  if(!prior||String(c[2])>String(prior[2]))current.set(k,c);
 }
 const counts=new Map<string,number>();
 const items=[],products=[];
 for(const c of current.values()){
  const id=String(c[0]),sku=String(c[1]),shop=names.get(id)??(id.startsWith('cloud-')?decodeURIComponent(id.slice(6)):id);
  const offer=String(c[3]??''),name=String(c[4]||offer||sku),project=String(c[5]??''),sub=String(c[6]??'');
  const purchase=typeof c[8]==='number'?c[8]:null,pack=typeof c[9]==='number'?c[9]:null;
  const total=purchase===null||pack===null||typeof c[10]!=='number'?null:Math.round((purchase+pack+c[10])*100)/100;
  items.push({s:shop,k:sku,offer,name,project,sub});
  products.push({shop,sku,offer,name,project:project||null,purchase,pack,total});
  counts.set(shop,(counts.get(shop)??0)+1);
 }
 const stores=(seed?.directory??[]).map(s=>({...s,skus:counts.get(s.name)??0}));
 const ver=Date.parse(at)||1;
 return {shops,generated:at,versions:[ver],filters:[],clusters:{},has_inventory:false,
  '/admin/stores':{stores},'/preview-products':products,'/fx':seed?.fx,
  '/data':{ver,periods:[],issues:[],publication:{}},
  '/workbench-context':{standalone:true,items,ver,bizCalendar:seed?.calendar??{}},
  '/period-rule':{standalone:true,today,first:today,latest:today,weekday:seed?.weekday??0}
 };
}
