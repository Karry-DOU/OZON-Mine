import {SkuCategoryProvider} from './sku-category-context';
import {headers} from 'next/headers';
import Dashboard from './dashboard';
import { requireChatGPTUser } from './chatgpt-auth';
import {canReadAccessLog} from '../lib/access-log-reader-server';
export const dynamic = 'force-dynamic';
export default async function Home({searchParams}:{searchParams:Promise<{sample?:string}>}) {
  const user=await requireChatGPTUser((await searchParams)?.sample==='1'?'/?sample=1':'/');
  const accessLogVisible=await canReadAccessLog(user).catch(()=>false);
  return <SkuCategoryProvider><Dashboard loginAdmin={(await headers()).get('x-workbench-owner')==='1'} email={user.email||''} accessLogVisible={accessLogVisible}/></SkuCategoryProvider>;
}
