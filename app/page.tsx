import {SkuCategoryProvider} from './sku-category-context';
import {headers} from 'next/headers';
import Dashboard from './dashboard';
import { requireChatGPTUser } from './chatgpt-auth';
import {canReadAccessLog} from '../lib/access-log-reader-server';
export const dynamic = 'force-dynamic';
export default async function Home() {
  const user=await requireChatGPTUser();
  const accessLogVisible=await canReadAccessLog(user).catch(()=>false);
  return <SkuCategoryProvider><Dashboard loginAdmin={(await headers()).get('x-workbench-owner')==='1'} email={user.email||''} accessLogVisible={accessLogVisible}/></SkuCategoryProvider>;
}
