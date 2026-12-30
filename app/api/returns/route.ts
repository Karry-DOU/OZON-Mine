import {env} from 'cloudflare:workers';
import {authorize, failure, getStores, reply} from '../../../lib/server';
import {rememberReturnProducts} from '../../../lib/sku-categories-server';
import {ozon} from '../../../lib/ozon';
import {decodeReportPage, reportBody} from '../../../lib/returns';

export async function GET(request:Request) {
  try {
    await authorize(request);
    const p=new URL(request.url).searchParams;
    const kind=p.get('kind');
    if(kind!=='returns'&&kind!=='removals')throw new Error('报表类型无效');
    const body=reportBody(kind,p.get('from')??'',p.get('to')??'',p.get('cursor')??'');
    const store=(await getStores()).find(s=>s.enabled&&s.id===p.get('store'));
    if(!store)throw new Error('店铺不存在或已停用');
    const path=kind==='returns'?'/v1/returns/list':'/v1/removal/from-stock/list';
    const page=decodeReportPage(kind,await ozon({...store,requestSource:'returns-view'},path,body));
    if(env.DB) await rememberReturnProducts(env.DB,store.id,store.client_id,page.rows).catch(() => {
      console.warn('退货页商品标识暂未写入货号目录');
    });
    return reply(page);
  }catch(error){return failure(error);}
}
