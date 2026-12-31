import type {LedgerMeta} from './sites-reports';
import {reportSource} from './lite-server';
import type {CloudDay,Line,ReturnReview} from './cloud-source';
import {addMetrics} from './ads-model';
import {periodRates} from './daily-fx';
import {cloudSettlement} from './cloud-settlement';

const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
function bounds(start:string,monthly:boolean){
 return monthly?shift(new Date(Date.UTC(+start.slice(0,4),+start.slice(5,7),1)).toISOString().slice(0,10),-1):shift(start,6);
}
export async function cloudView(id:string,meta:LedgerMeta,params:URLSearchParams,scope:string[]){
 const monthly=params.get('mode')==='month',ads=params.get('page')==='5';
 const starts=[...new Set(params.getAll('start'))].sort();
 if(!starts.length||starts.length>60||starts.some(s=>!/^\d{4}-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s))))throw Error('请选择有效周期');
 const [shop,project,sub,product]=scope;
 const filtered=!!(project||sub||product);
 if(ads&&filtered)throw Error('云端广告日报按活动汇总，请清除商品筛选');
 const items=meta['/workbench-context'].items as {s:string;k:string;project:string;sub:string;name:string}[];
 const names=new Map((items||[]).filter(x=>(!project||project===x.project)&&(!sub||sub===x.sub)&&(!product||product===x.name))
   .map(x=>[x.s+'|'+x.k,x.name]));
 const last=bounds(starts[starts.length-1],monthly);
 const source=await reportSource(id,starts[0],last);
 const rates=!ads&&params.get('page')!=='8'?await periodRates(meta['/fx']?.rates,starts[0],last):null;
 const periods=[];
 for(const start of starts){
  const end=bounds(start,monthly);
  const report=await source.project(start,end);
  const days=report.days.filter(d=>(!shop||d.shop===shop)&&d.kind===(ads?'ads':'seller'));
  const impacted=report.facts.filter(f=>f.state!=='原始'&&(f.cells[4]==='广告花费')===ads&&
    (!shop||days.some(d=>d.storeId===f.cells[0]))&&(!filtered||days.some(d=>d.storeId===f.cells[0]&&names.has(d.shop+'|'+f.cells[3]))));
  const issues=impacted.filter(f=>f.locked||f.state==='平台变更').length;
  const note=(impacted.some(f=>!!f.by)?' · 含人工修正':'')+(issues?' · '+issues+' 项待核对':'');
  const orderLines:Line[]=[],finance:Line[]=[],returns:Line[]=[],adLines:Line[]=[],campaignRows:Line[]=[];
  const match=(r:Line)=>!filtered||names.has(r[1]+'|'+r[2]);
  const campaigns=[];
  const returnReviews:(ReturnReview&{shop:string})[]=[];
  const byCampaign=new Map<string,{shop:string;rows:NonNullable<CloudDay['ads']>}>();
  const coverage=new Map<string,number>();
  for(const block of days){
    coverage.set(block.shop,(coverage.get(block.shop)||0)+1);
    if(block.kind==='ads'){
     for(const a of block.ads){
      campaigns.push(a);
      adLines.push([a.date,block.shop,null,a.title,'活动日报',a.spend,a.views,a.clicks,null,a.campaignId]);
      const key=JSON.stringify([block.shop,a.campaignId]);
      const group=byCampaign.get(key)??{shop:block.shop,rows:[] as NonNullable<CloudDay['ads']>};
      group.rows.push(a);byCampaign.set(key,group);
     }
    }else{
     for(const row of block.returnReviews??[]){
       if(!filtered||names.has(block.shop+'|'+row.sku))returnReviews.push({...row,shop:block.shop});
     }
     for(const [src,dest] of [[block.orderLines,orderLines],[block.finance,finance],[block.returns,returns]] as const){
      for(const r of src)if(match(r)){r[3]=r[3]||names.get(r[1]+'|'+r[2])||'';dest.push(r)}
     }
    }
  }
  for(const {shop,rows} of byCampaign.values()){
   const a=rows[0],m=addMetrics(rows);
   campaignRows.push([shop,a.campaignId,a.title,null,m.spend,m.views,m.clicks,m.views&&m.clicks!=null?m.clicks/m.views:null,
    rows.filter(r=>r.views!==null&&r.clicks!==null).length,rows.length]);
  }
  const mix:Record<string,number>=Object.create(null);
  const sum=(rows:Line[],col:number)=>rows.reduce((n,r)=>n+Number(r[col]),0);
  for(const r of orderLines)mix[String(r[1])]=(mix[String(r[1])]||0)+Number(r[8]);
  const has=days.length>0&&!ads,units=has?sum(orderLines,7):null;
  const customer=has?sum(returns.filter(r=>r[4]==='顾客退货'),7):null;
  const refused=has?sum(returns.filter(r=>r[4]==='取消 / 拒收'),7):null;
  const returned=has?sum(returns,7):null;
  const metrics=addMetrics(campaigns),pairs=campaigns.filter(r=>r.views!==null&&r.clicks!==null);
  const traffic=addMetrics(pairs);
  const until=days.at(-1)?.day??null;
  const ad={...metrics,a:days.length&&ads?metrics.spend:null,adSales:metrics.revenue,ctrViews:traffic.views,ctrClicks:traffic.clicks,
    ctr:traffic.views&&traffic.clicks!==null?traffic.clicks/traffic.views:null,coverage:{rows:campaigns.length,pairs:pairs.length},until:ads?until:null};
  const dates=new Set(days.map(d=>d.day)),covered=dates.size;
  const settlement=rates?cloudSettlement({finance,orders:orderLines,sources:report.financeSources,product:source.product,dates,rates}):null;
  const salesRows=settlement?[]:finance.filter(row=>row[5]==='销售入账'||row[5]==='销售冲回');
  const {notes,...summary}=settlement??{rev:salesRows.length?sum(salesRows,7):null,profit:null,margin:null,problems:[],skuRows:[],expenseRows:[],notes:[]};
  const uneven=[...coverage.values()].some(n=>n!==covered);
  const gaps=covered&&Date.parse(until!)-Date.parse(days[0].day)!==(covered-1)*86400000;
  periods.push({start,end,until,coverage:until,ad,adLines,campaignRows,orderLines,finance,returns,returnReviews,mix,
   orders:has?new Set(orderLines.map(r=>r[1]+'|'+r[4])).size:null,units,sales:has?sum(orderLines,8):null,
   ...summary,customer,refused,returned,
   unknown:returned===null?null:returned-Number(customer)-Number(refused),
   returnRate:units?Number(returned)/units:null,customerRate:units?Number(customer)/units:null,
   cloudNote:covered?days[0].day+' 至 '+until+' · 已同步 '+covered+' 天 · '+coverage.size+' 家店铺'+(uneven?' · 店铺覆盖不一致':'')+(gaps?' · 日期不连续':'')+note+
     (notes.length?' · '+notes.join(' · '):'')+
     (returnReviews.length?' · '+returnReviews.length+' 条退货记录待核实，未计入统计':''):'该周期暂无云端数据'});
 }
 await source.verify();
 return {periods,reportVersion:meta.versions[0],unresolved:[],editVer:null,latest:null};
}
