import {env} from 'cloudflare:workers';
import {authorize,failure,getStores,readState,reply,stateRange} from '../../../lib/server';
import {ledger} from '../../../lib/sites-reports';
import {liteId} from '../../../lib/lite-source';
import type {RecordRow} from '../../../lib/lite-master';
import {defaultZone,localDay} from '../../../lib/operating-day';
import {readCategoryData} from '../../../lib/sku-categories-server';
import type {StockSnapshot} from '../../../lib/inventory-types';
import {compareStock,monday,shiftDate,stockWeekPrefix,type WeeklySnapshot} from '../../../lib/stock-weekly-snapshot';

export async function GET(request:Request){
  try{
    await authorize(request);
    if(!env.DB)throw Error('库存数据库未连接');
    const q=new URL(request.url).searchParams,range=q.get('weeks')??'4';
    if(!['4','8','all'].includes(range))return reply({error:'请选择近 4 周、近 8 周或全部'},400);
    const weeks=range==='all'?'all':range==='8'?8:4;
    const selected=q.get('storeId')||q.get('store'),category=q.get('categoryId');
    const enabled=(await getStores()).filter(s=>s.enabled);
    const stores=enabled.map(({id,name})=>({id,name}));
    const scope=stores.filter(s=>!selected||selected===s.id);
    if(selected&&!scope.length)return reply({error:'店铺不存在或已停用，请重新选择'},400);
    const today=localDay(new Date(),defaultZone),currentWeek=monday(today);
    const from=weeks==='all'?'':shiftDate(currentWeek,-7*(weeks+1));
    const {meta,id}=await ledger();
    // Bound the history scan, but retain the first known week across enabled
    // shops so a missing store doesn't disappear when it is selected alone.
    const [catalog,rows,first,parts]=await Promise.all([
      readCategoryData(env.DB,enabled.map(s=>({id:s.id,name:s.name,clientId:s.client_id})),meta['/preview-products']??[]),
      id===liteId?stateRange<RecordRow>('lite:v1:row:p:'):[],
      env.DB.prepare(`SELECT min(substr(key,-10)) AS firstWeek FROM monitor_state
        WHERE key>=? AND key<? AND substr(key,1,length(key)-10) IN (SELECT value FROM json_each(?))`)
        .bind(stockWeekPrefix,stockWeekPrefix+'\uffff',JSON.stringify(stores.map(s=>stockWeekPrefix+s.id+':')))
        .first<{firstWeek:string|null}>(),
      Promise.all(scope.map(async s=>{
        const [raw,history]=await Promise.all([
          readState<StockSnapshot>('inventory:'+s.id),
          stateRange<WeeklySnapshot>(stockWeekPrefix+s.id+':',from,currentWeek)
        ]);
        return {id:s.id,raw,history:history.filter(h=>h.storeId===s.id&&h.source==='api-monday-earliest')};
      }))
    ]);
    const current=new Map<string,StockSnapshot>();
    for(const p of parts)if(p.raw)current.set(p.id,p.raw);
    const report=compareStock({stores:scope,catalog,current,today,weeks,costRows:rows,
      history:parts.flatMap(p=>p.history),firstWeek:first?.firstWeek??undefined,
      categoryId:category==='uncategorized'?null:category||undefined});
    return reply({...report,stores});
  }catch(e){return failure(e)}
}
