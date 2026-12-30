export class AdReportError extends Error {
 code:string;diagnostic:string;
 constructor(code:string,message:string,diagnostic=''){super(message);this.name='AdReportError';this.code=code;this.diagnostic=diagnostic;}
}
export function reportShape(raw:unknown){
 const type=(v:unknown)=>v===null?'null':Array.isArray(v)?'array':typeof v;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return `root:${type(raw)}`;
 // Structural metadata only: never retain field values, tokens or raw upstream errors.
 const known=['rows','data','result','report','error','message','code'];
 return `root:object;fields:${Object.keys(raw).length};`+known.filter(k=>Object.hasOwn(raw,k)).map(k=>`${k}:${type((raw as Record<string,unknown>)[k])}`).join(';');
}
export function reportRows(input:unknown,label:string):Record<string,unknown>[] {
 const raw=input as Record<string,unknown>|null;
 const shape=reportShape(raw);
 if(raw?.error||raw?.code&&raw?.message)throw new AdReportError('REMOTE_REPORT_ERROR',`${label}返回错误结果，请稍后重试`,shape);
 if(raw===null||raw&&typeof raw==='object'&&!Array.isArray(raw)&&(Object.keys(raw).length===0||Object.hasOwn(raw,'rows')&&raw.rows===null))throw new AdReportError('EMPTY_REPORT',`${label}返回空内容，暂无法确认明细；未按零计算`,shape);
 if(!Array.isArray(raw?.rows))throw new AdReportError('REPORT_FORMAT',`${label}暂无法解析，已保留其他有效数据`,shape);
 return raw.rows;
}
export type ReportTask={kind:'cpc'|'selected'|'all';ids?:string[]};
export type ReportIssue={task:ReportTask;code:string;message:string;at:string;diagnostic:string};
export const taskLabel=(task:ReportTask)=>task.kind==='all'?'全商品推广':task.kind==='selected'?'选品推广':'点击广告商品';
export function reportIssue(task:ReportTask,error:unknown,at=new Date().toISOString()):ReportIssue{
 return {task:{...task,ids:task.ids?[...task.ids]:undefined},code:error instanceof AdReportError?error.code:'REPORT_PARSE',message:error instanceof AdReportError?error.message:`${taskLabel(task)}明细无法读取，请重试；其他报表不受影响`,at,diagnostic:error instanceof AdReportError?error.diagnostic:'parse-failed'};
}
export function selectAdSnapshot<T extends {status:string;error?:string}>(current:T|null,saved:T|null){
 const fallback=!!saved&&!!current&&(current.status!=='complete'||!!current.error);
 return {data:fallback?saved:current||saved,fallback};
}
export function failedReportRetry(job:import('./ads-server').Job){
 if(!job?.issues?.length||job.status==='running')return null;
 return {...job,status:'running' as const,tasks:job.issues.map((i:ReportIssue)=>i.task),index:0,uuid:undefined,issues:[],partialErrors:[],error:undefined,nextAttemptAt:undefined,transientAttempts:0};
}
