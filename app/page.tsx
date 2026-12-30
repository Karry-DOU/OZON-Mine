import {SkuCategoryProvider} from './sku-category-context';
import {canReadLedger} from '../lib/sites-reports';
import Dashboard from './dashboard';
import { requireChatGPTUser } from './chatgpt-auth';
import {canReadAccessLog} from '../lib/access-log-reader-server';
export const dynamic = 'force-dynamic';
export default async function Home({searchParams}:{searchParams:Promise<{sample?:string}>}) {
  const user=await requireChatGPTUser((await searchParams)?.sample==='1'?'/?sample=1':'/');
  if(!canReadLedger(user.email))return <main>此工作台仅限授权账号访问</main>;
  const accessLogVisible=await canReadAccessLog(user).catch(()=>false);
  return <SkuCategoryProvider><Dashboard email={user.email||''} accessLogVisible={accessLogVisible}/></SkuCategoryProvider>;
}
