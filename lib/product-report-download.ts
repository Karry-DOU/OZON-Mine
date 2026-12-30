import {sellerReportFile} from './ozon-request-server';
import type {Store} from './server';

export class ReportFileUnavailable extends Error{
  constructor(status:number){super('商品报告下载链接已失效（HTTP '+status+'）');}
}
function reportUrl(value:string, base?:URL) {
  let url:URL;
  try { url=new URL(value,base); }
  catch { throw new Error('商品报告下载地址无法验证'); }
  if(url.protocol!=='https:' || !/(^|\.)(ozon\.ru|ozone\.ru)$/.test(url.hostname) ||
     url.username || url.password || url.port) throw new Error('商品报告下载地址无法验证');
  return url;
}

export async function downloadProductReport(file:string,store:Store,source:string) {
  let url=reportUrl(file);
  for(let hop=0;hop<=5;hop++){
    const response=await sellerReportFile(store,url,source);
    if(response.ok) return response.text();
    await response.body?.cancel();
    if([401,403,404,410].includes(response.status))throw new ReportFileUnavailable(response.status);
    if(![301,302,303,307,308].includes(response.status)) {
      throw new Error('商品报告下载失败（HTTP '+response.status+'）');
    }
    const next=response.headers.get('location');
    if(!next) throw new Error('商品报告跳转缺少下载地址');
    url=reportUrl(next,url);
  }
  throw new Error('商品报告下载跳转次数过多');
}
