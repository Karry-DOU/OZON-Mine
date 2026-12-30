import {notFound} from 'next/navigation';
import {canReadAccessLog} from '../../../lib/access-log-reader-server';
import {requireChatGPTUser} from '../../chatgpt-auth';
import {AccessLogViewer} from '../../access-log-viewer';
import {PageVisit} from '../../page-visit';

export const dynamic='force-dynamic';
export const metadata={title:'访问记录 · OZON工作台'};

export default async function AccessLogPage(){
  const user=await requireChatGPTUser('/settings/access-log');
  if(!await canReadAccessLog(user))notFound();
  return <><PageVisit module="access-records"/><AccessLogViewer/></>;
}
