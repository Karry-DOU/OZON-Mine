'use client';
import {TableSkeleton} from './table-skeleton';

import {FilterSelect} from './filter-select';
import {FilterDate} from './filter-date';
import {useEffect,useState,type FormEvent} from 'react';
import {settingsHref} from '../lib/visit-navigation';
import {ChevronLeft,Clock3} from 'lucide-react';
import {anonymousVisitor,visitModules,type VisitPage} from '../lib/visit-log';
import './access-log.css';

type Filters={from:string;to:string;account:string;module:string};
type Query={filters:Filters;cursors:string[]};
type Result={query:Query;page?:VisitPage;error?:string;denied?:boolean};
const emptyFilters:Filters={from:'',to:'',account:'',module:''};
const timeFormat=new Intl.DateTimeFormat('zh-CN',{
  timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});

export function AccessLogViewer(){
  const [draft,setDraft]=useState<Filters>(emptyFilters);
  const [accountScope,setAccountScope]=useState<'all'|'email'|'anonymous'>('all');
  const [query,setQuery]=useState<Query>({filters:emptyFilters,cursors:[]});
  const [result,setResult]=useState<Result|null>(null);
  const [formError,setFormError]=useState('');
  const current=result?.query===query?result:null;
  const page=current?.page;
  const filtered=Object.values(query.filters).some(Boolean);
  useEffect(()=>{
    const controller=new AbortController();
    async function read(){
      const params=new URLSearchParams();
      for(const [key,value] of Object.entries(query.filters))if(value)params.set(key,value);
      const cursor=query.cursors.at(-1);
      if(cursor)params.set('cursor',cursor);
      try{
        const response=await fetch('/api/access-log'+(params.size?'?'+params:''),{
          signal:controller.signal,cache:'no-store',referrerPolicy:'no-referrer'
        });
        if(controller.signal.aborted)return;
        if(response.status===401||response.status===403){
          setResult({query,denied:true,error:'当前账号无权查看访问记录。'});
          return;
        }
        if(!response.ok){
          const body=await response.json().catch(()=>null) as {error?:string}|null;
          throw new Error(body?.error||'读取访问记录失败');
        }
        const data=await response.json() as VisitPage;
        if(!controller.signal.aborted)setResult({query,page:data});
      }catch(error){
        if(!controller.signal.aborted)setResult({query,error:error instanceof Error?error.message:'读取访问记录失败'});
      }
    }
    void read();
    return ()=>controller.abort();
  },[query]);
  useEffect(()=>{
    function includeCurrentVisit(){
      setQuery(previous=>previous.cursors.length||Object.values(previous.filters).some(Boolean)?previous:{...previous});
    }
    function restore(event:PageTransitionEvent){
      if(event.persisted)setQuery(previous=>({...previous,cursors:[]}));
    }
    window.addEventListener('kroom:access-log-visited',includeCurrentVisit,{once:true});
    window.addEventListener('pageshow',restore);
    return ()=>{
      window.removeEventListener('kroom:access-log-visited',includeCurrentVisit);
      window.removeEventListener('pageshow',restore);
    };
  },[]);
  function submit(event:FormEvent){
    event.preventDefault();
    if(draft.from&&draft.to&&draft.from>draft.to){setFormError('结束日期须等于或晚于开始日期');return;}
    setFormError('');
    const account=accountScope==='anonymous'?anonymousVisitor:accountScope==='email'?draft.account.trim():'';
    setQuery({filters:{...draft,account},cursors:[]});
  }
  function reset(){
    setDraft(emptyFilters);setAccountScope('all');setFormError('');
    setQuery({filters:emptyFilters,cursors:[]});
  }
  return <div className="app-shell access-log-shell">
    <main className="access-log-content">
      {/* A native document link avoids waiting for the client router to load the dashboard. */}
      <a href={settingsHref} className="access-log-back"><ChevronLeft size={18} aria-hidden="true"/>返回网站设置</a>
      <header className="access-log-heading">
        <h1>访问记录</h1>
        <span><Clock3 size={16} aria-hidden="true"/>北京时间（UTC+8）</span>
      </header>
      {current?.denied?<p className="notice error" role="alert">{current.error}</p>:<section className="panel access-log-panel" aria-label="访问记录查询">
        <form className="access-log-filters work-filter-surface" onSubmit={submit} aria-label="筛选访问记录">
          <label>开始日期<FilterDate label="开始日期" value={draft.from} max={draft.to||undefined} onValueChange={nextValue=>setDraft({...draft,from:nextValue})}/></label>
          <label>结束日期<FilterDate label="结束日期" value={draft.to} min={draft.from||undefined} onValueChange={nextValue=>setDraft({...draft,to:nextValue})}/></label>
          <label>访问账号<FilterSelect value={accountScope} onValueChange={nextValue=>setAccountScope(nextValue as typeof accountScope)}>
            <option value="all">全部账号</option><option value="email">指定账号</option><option value="anonymous">{anonymousVisitor}</option>
          </FilterSelect></label>
          {accountScope==='email'&&<label className="access-log-email">账号邮箱<input type="email" required autoComplete="off" maxLength={254} value={draft.account}
            onChange={e=>setDraft({...draft,account:e.target.value})} placeholder="输入完整邮箱"/></label>}
          <label>页面或模块<FilterSelect value={draft.module} onValueChange={nextValue=>setDraft({...draft,module:nextValue})}>
            <option value="">全部页面</option>{Object.entries(visitModules).map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </FilterSelect></label>
          <div className="access-log-actions"><button className="button primary" type="submit">查询</button>
            <button className="text-button" type="button" onClick={reset}>清空筛选</button></div>
          {formError&&<p className="form-error" role="alert">{formError}</p>}
        </form>
        {!current?<TableSkeleton columns={3} rows={6} label="正在读取访问记录"/>:
        <div className="table-scroll">
          <table className="access-log-table"><thead><tr><th scope="col" aria-sort="descending" className="num">访问时间</th><th scope="col">访问账号</th><th scope="col">页面或模块</th></tr></thead>
            <tbody>{page?.rows.map(row=><tr key={row.id}>
              <td className="num"><time dateTime={row.at}>{timeFormat.format(new Date(row.at))}</time></td><td>{row.account}</td><td>{visitModules[row.module]}</td>
            </tr>)}</tbody>
          </table>
        </div>}
        {current?.error&&<div className="access-log-state" role="alert">{current.error} <button className="text-button" onClick={()=>setQuery({...query})}>重试</button></div>}
        {page&&!page.rows.length&&<p className="access-log-state" role="status">{filtered?'当前筛选条件下没有访问记录':'暂无访问记录'}</p>}
        <div className="table-foot"><span aria-live="polite">第 {query.cursors.length+1} 页{page?' · 本页 '+page.rows.length+' 条':''}</span>
          <div><button type="button" disabled={!query.cursors.length} onClick={()=>setQuery({...query,cursors:query.cursors.slice(0,-1)})}>上一页</button>
            <button type="button" disabled={!page?.nextCursor} onClick={()=>{if(page?.nextCursor)setQuery({...query,cursors:[...query.cursors,page.nextCursor]});}}>下一页</button></div>
        </div>
      </section>}
    </main>
  </div>;
}
