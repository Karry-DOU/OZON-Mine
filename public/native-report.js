// The React host owns routing, authentication and the business scope.
window.createReportView=function(reportRoot,X,reportRequest,navigate,loadData,registry,signal,upload,loadExcel){
 const el=id=>reportRoot.getElementById(id),main=el('main'),filters=el('filters');
 let csrf=X.csrf;
 const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const fmt=v=>v==null?'待核':Number(v).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
 const scope={value:''},basis={value:'1'},exclude={value:X.issue?'1':'0'};
 const analysis=()=>main.isConnected&&[0,5,6,8,10].includes(page);
 const quietMotion=matchMedia('(prefers-reduced-motion: reduce)');
 let page=-1;
 const sortTables=(()=>{
 const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
 function key(cell){
   const v=(cell.dataset.raw??cell.textContent).trim();
   if(!v||/^(—|暂无数据|待核|暂无记录|该周期无库存快照)$/.test(v))return null;
   const s=v.replace(/[,%₽¥\s]/g,'');
   if(/^[+-]?\d+(\.\d+)?$/.test(s)&&s.length<16)return Number(s);
   return v
 }
 function sort(grid,index,dir){
   const th=grid.tHead.rows[0].cells[index];if(!th)return;
   const body=grid.tBodies[0], order=dir==='ascending'?1:-1;
   const rows=Array.from(body.rows,(row,i)=>({row,i,v:key(row.cells[index])}));
   rows.sort((a,b)=>{
     if(a.v===null||b.v===null)return (a.v===null)-(b.v===null)||a.i-b.i;
     if(typeof a.v!==typeof b.v)return typeof a.v==='number'?-1:1;
     return order*(typeof a.v==='number'?a.v-b.v:collator.compare(a.v,b.v))||a.i-b.i
   });
   const fragment=document.createDocumentFragment();
   for(const {row} of rows)fragment.append(row);
   body.append(fragment);
   for(const h of grid.tHead.rows[0].cells)h.removeAttribute('aria-sort');
   th.setAttribute('aria-sort',dir);grid.parentElement.scrollTop=0
 }
 (typeof reportRoot==='undefined'?document:reportRoot).addEventListener('click',e=>{
   const b=e.target.closest('button.orderBy');if(!b)return;
   const th=b.closest('th'),grid=th.closest('table');
   const dir=th.getAttribute('aria-sort')==='ascending'?'descending':'ascending';
   sort(grid,th.cellIndex,dir);
   const trace=grid.closest('.trace');
   if(trace)trace.order=[th.cellIndex,dir]
 });
 return sort
})();
function table(head,rows,raw=rows){const numeric=h=>/^(在库|在途|申请中|货值单价|.*货值|待上架|买家退回|供货运输|调拨|入库费|退仓费|仓储费|店铺服务费|推广费|赔偿费|尾程费|收单费|平台费|取消\/退款费|其他费用|额外损失|结算取值|付费件数|付费容量（毫升）|销量|实际销售额|结算量|结算销售额|成本|毛利润|原始金额|结算取值|原表行|数量|花费|展示|可售|评分|采购价|打包价|总价|行号|行数|金额.*|旧额|新额|旧行|新行|未匹配|普通行|普通费用|SKU0行|SKU0费用|总费用|SKU0销售额|费用|推广销售额|暂存行|暂存额|历史行|历史额|分仓数|读取|有效|过滤零费用|展现|商品数|有效行|总行|点击|加购|CTR|记录数|件数|可用|在途字段|供货字段|RUB.*)$/.test(h);const cols=head.split(' ');return '<div class=scroll><table><thead><tr>'+head.split(' ').map(h=>'<th class="'+(numeric(h)?'num':'')+'"><button type=button class=orderBy>'+esc(h)+'</button></th>').join('')+'</tr></thead><tbody>'+rows.map((r,i)=>'<tr>'+r.map((v,j)=>'<td data-raw="'+esc(raw[i][j]??'')+'" class="'+(numeric(cols[j])?'num':'')+'">'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(rows.length?'':'暂无记录')+'</div>'}
function setSegment(group,index){
 const buttons=group.querySelectorAll('button');
 group.style.setProperty('--count',String(buttons.length||1));
 group.style.setProperty('--selected',index);
 const tabs=group.getAttribute('role')==='tablist';
 buttons.forEach((b,i)=>{
   b.setAttribute(tabs?'aria-selected':'aria-pressed',String(i===index));
   b.classList.toggle('active',i===index);
   if(tabs)b.tabIndex=i===index?0:-1
 })
}
function enterContent(node){
 if(quietMotion.matches||!node)return;
 const old=node.getAnimations().find(a=>a.id==='enter');
 const start=old?getComputedStyle(node).opacity:'.76';
 const pose=old?getComputedStyle(node).transform:'translateY(4px)';
 old?.cancel();
 node.animate([{opacity:start,transform:pose},{opacity:1,transform:'none'}],{id:'enter',duration:145,easing:'cubic-bezier(.2,.7,.3,1)'})
}
const Compare=(()=>{
 function bindActions(root){
   root.addEventListener('click',e=>{
     const b=e.target.closest('button');if(!b)return;
     if(b.hasAttribute('data-week-settings'))settings();
     if(b.hasAttribute('data-drop'))drop(Number(b.dataset.drop));
     if(b.hasAttribute('data-cancel-picker'))el('picker').close()
   })
 }
 bindActions(typeof reportRoot!=='undefined'?reportRoot:document);
 const colors=['#82ace8','#f1b76d','#ae96da','#63c6b7','#ed8e9d','#91c4dd','#c4c978'];
 let paintId=0;
 function gradientSet(stops){
   const prefix='oz-series-'+(++paintId)+'-';
   const defs=stops.map(([light,deep],i)=>'<linearGradient id="'+prefix+i+'" x1="0" x2="0" y1="0" y2="1"><stop stop-color="'+light+'"/><stop offset="1" stop-color="'+deep+'"/></linearGradient>').join('');
   return {defs:'<defs>'+defs+'</defs>',fill:i=>'url(#'+prefix+i+')'};
 }
 const days=['周一','周二','周三','周四','周五','周六','周日'];
 const iso=d=>d.toISOString().slice(0,10), add=(s,n)=>iso(new Date(Date.parse(s)+n*86400000)), weekday=s=>(new Date(s).getUTCDay()+6)%7;
 let rule,mode=localStorage.getItem('ozon.mode')==='month'?'month':'week',pending,year,requestId=0,busy=false,notice='',columns=[],last=null,selected={month:[],week:[]};
 const end=s=>mode==='week'?add(s,6):iso(new Date(Date.UTC(+s.slice(0,4),+s.slice(5,7),0)));
 const weekCode=s=>X.bizCalendar?.[add(s,3)]||X.bizCalendar?.[s]||'未配置编号';
 const cutoff=()=>page===6||rule.latest>rule.today?rule.today:rule.latest;
 const rangeTitle=s=>mode==='week'?weekCode(s)+'（'+s+' 至 '+end(s)+'）':s.slice(0,7);
 const label=s=>mode==='week'&&weekCode(s)!=='未配置编号'?weekCode(s):rangeTitle(s);
 const filter={project:'',sub:'',product:''};
 let editVer,returnIssues=[],adLast=null,liveStock=true,liveStamp='',fxBusy=false,fxMonth='',fxNotice='';
 function business(){
   if(typeof reportRoot!=='undefined')return;
   const bar=el('biz');if(!bar)return;
   let rows=X.items.filter(p=>!scope.value||p.s===scope.value);
   bar.innerHTML='';
   for(const [key,caption,field] of [['project','项目','project'],['sub','子项目','sub'],['product','品名','name']]){
     const select=document.createElement('select');select.setAttribute('aria-label',caption);select.id='biz-'+key;
     const values=[...new Set(rows.map(p=>p[field]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));
     if(!values.includes(filter[key]))filter[key]='';
     select.add(new Option('全部'+caption,''));
     for(const value of values)select.add(new Option(value,value));
     select.value=filter[key];bar.append(select);
     select.onchange=()=>{filter[key]=select.value;render()};
     if(filter[key])rows=rows.filter(p=>p[field]===filter[key]);
   }
   const reset=document.createElement('button');reset.textContent='重置';reset.onclick=()=>{scope.value='';for(const k in filter)filter[k]='';scope.dispatchEvent(new Event('change',{bubbles:true}))};bar.append(reset);
 }
 const start=s=>mode==='month'?s.slice(0,7)+'-01':add(s,-((weekday(s)-rule.weekday+7)%7));
 const key=()=>mode==='month'?'ozon.months':'ozon.weeks.'+rule.weekday;
 const active=()=>analysis()&&el('compare');
 async function api(url,payload){
   let opts={};if(payload){const data=new FormData();data.set('csrf',csrf);for(let k in payload)data.set(k,payload[k]);opts={method:'POST',body:data}}
   const r=await (typeof reportRequest!=='undefined'?reportRequest:fetch)(url,opts);if(r.redirected){location.reload();throw Error('请重新登录')}
   const data=await r.json();if(!r.ok)throw Error(data.error||'请求失败');return data
 }
 function restore(){
   if(mode==='week'&&rule.weekday==null)return;
   let saved=[];try{saved=JSON.parse(localStorage.getItem(key())||'[]').filter(s=>/^\d{4}-\d\d-\d\d$/.test(s)&&s<=rule.today&&start(s)===s)}catch{}
   const latest=start(rule.latest>rule.today?rule.today:rule.latest);
   const first=start(rule.first);
   saved=saved.filter(s=>s>=first);
   const defaults=[3,2,1,0].map(n=>mode==='week'?add(latest,-7*n):new Date(Date.UTC(+latest.slice(0,4),+latest.slice(5,7)-1-n,1)).toISOString().slice(0,10)).filter(s=>s>=first);
   selected[mode]=saved.length?saved.sort():defaults
 }
 let previousHead=null;
 function versionPicker(){
   let bar=el('reportVersions');
   if(!bar){
     bar=document.createElement('div');bar.id='reportVersions';
     bar.className='seg';bar.setAttribute('role','group');bar.setAttribute('aria-label','报表版本');
     bar.innerHTML='<button type="button"></button><button type="button"></button>';
     el('periodSegment').after(bar);
     bar.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>{
       if((previousHead===X.ver)===(i===1))return;
       previousHead=i===1?X.ver:null;
       el('periodBody').replaceChildren();
       render()
     });
   }
   const r=X.coverage;
   bar.hidden=!(r?.canCheck&&['issues','ok'].includes(r.status)&&r.previous&&r.previous!==X.ver);
   if(bar.hidden||previousHead!==X.ver)previousHead=null;
   if(!bar.hidden){
     bar.children[0].textContent='当前版 #'+X.ver;
     bar.children[1].textContent='更新前 #'+r.previous;
     setSegment(bar,previousHead?1:0);
   }
 }
 async function mount(){
   const id=++requestId;
   if(page===6){liveStamp='';notice=''}
   el('period').textContent=page===6?'库存快照 · CNY · 北京时间':page===8?'周期对比':'周期对比 · RUB';
   if(!el('compare'))main.innerHTML='<div id="compare" aria-live="polite"></div>';
   const was=el('periodBody');
   if(was){if(was.dataset.view!==String(page))was.replaceChildren();was.inert=true;was.setAttribute('aria-busy','true')}
   const host=el('compare');
   // Only show a loading message for a slow response, not for every local read.
   setTimeout(()=>{if(id===requestId&&host.isConnected&&!host.childElementCount)host.textContent='正在读取周期…'},220);
   try{const next=await api('/period-rule');if(!active()||id!==requestId)return;rule=next;restore();render()}
   catch(e){if(active()&&id===requestId)el('compare').textContent=e.message}
 }
 function switchMode(m){if(m===mode)return;mode=m;localStorage.setItem('ozon.mode',m);restore();render()}
 function render(){
   if(!active())return;
   const unset=mode==='week'&&rule.weekday==null;
   const seq=selected[mode];
   if(!el('periodSegment')){
     el('compare').innerHTML='<div class="toolbar"><div class="seg" id="periodSegment" role="group" aria-label="统计周期"><button type=button>按周</button><button type=button>按月</button></div><button id=pickPeriods></button><button hidden disabled class=ruleButton>设置周规则</button><small id=ruleCaption class=push></small></div><div id=biz></div><div id=periodBody></div>';
     el('periodSegment').querySelectorAll('button').forEach((button,i)=>button.onclick=()=>switchMode(i?'month':'week'));
     el('pickPeriods').onclick=choose;
     el('compare').querySelector('.ruleButton').onclick=settings
   }
   versionPicker();
   let stockMode=el('stockMode');
   if(!stockMode){
     stockMode=document.createElement('div');stockMode.id='stockMode';stockMode.className='seg';stockMode.setAttribute('role','group');stockMode.setAttribute('aria-label','库存视图');
     stockMode.innerHTML='<button>库存快照</button><button>周期对比</button>';
     el('compare').prepend(stockMode);
     stockMode.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{liveStock=i===0;liveStamp='';notice='';render()})
   }
   stockMode.hidden=page!==6;setSegment(stockMode,liveStock?0:1);
   el('periodSegment').parentNode.hidden=page===6&&liveStock;
   if(document.documentElement.classList.contains('merged')){
     const biz=el('biz');
     if(!biz.parentElement.classList.contains('merged-scope')){
       const row=document.createElement('div');row.className='merged-scope';
       biz.before(row);row.append(biz)
     }
     if(filters.parentElement!==biz.parentElement)biz.before(filters)
   }
   business();if(page===6&&liveStock){liveView();return}
   setSegment(el('periodSegment'),mode==='week'?0:1);
   el('pickPeriods').hidden=unset;
   el('pickPeriods').textContent='选择周期　'+seq.length+' ▾';
   el('ruleCaption').textContent=rule.weekday==null?'尚未设置周起止日':'每周 '+days[rule.weekday]+' 至 '+days[(rule.weekday+6)%7];
   const region=el('periodBody');
   region.classList.toggle('detail-view',monitor&&typeof reportRoot!=='undefined');
   region.dataset.view=String(page);
   const html=(unset?'<section class="box blank"><h2>请先设置每周的起止日</h2><p>保存后即可选择一个或多个自定义周。</p><button class="action" data-week-settings>设置周规则</button></section>':
     '<div class="chips">'+seq.map((s,i)=>{
       const caption=label(s)+(s<=cutoff()&&(end(s)>cutoff()||end(s)===rule.today)?' · 截至 '+cutoff():'');
       return '<div class="rangeChip"><button title="'+esc(rangeTitle(s))+'" type=button data-period="'+i+'" aria-pressed="false">'+esc(caption)+'</button><button type=button class="chipAction" data-drop="'+i+'" aria-label="'+(seq.length>1?'移除':'更改')+esc(label(s))+'">'+(seq.length>1?'×':'▾')+'</button></div>'
     }).join('')+'</div><div id="modules" aria-live="polite">正在读取已保存的数据…</div>');
   ++requestId;
   if(unset){region.inert=false;region.removeAttribute('aria-busy');region.innerHTML=html;enterContent(region);return}
   if(!region.querySelector('.panel,.trace'))region.innerHTML=html;
   refresh(html)
 }
 function drop(i){if(selected[mode].length===1)return choose();selected[mode].splice(i,1);save()}
 function save(){localStorage.setItem(key(),JSON.stringify(selected[mode]));render()}
 function settings(){
   const picker=el('picker');
   picker.innerHTML='<h2>设置周规则</h2><p>选择一周的第一天，结束日为连续第七天。设置将保存在当前工作台。</p><div class=row><select id="weekDay" aria-label="每周起始日"><option value="">请选择起始日</option>'+days.map((d,i)=>'<option value="'+i+'" '+(i===rule.weekday?'selected':'')+'>'+d+' 至 '+days[(i+6)%7]+'</option>').join('')+'</select><button data-cancel-picker>取消</button><button class=primary id=saveWeek>保存并按周查看</button></div><p id=ruleError></p>';
   el('saveWeek').onclick=async()=>{try{rule=await api('/period-rule',{weekday:el('weekDay').value});picker.close();mode='week';localStorage.setItem('ozon.mode',mode);restore();render()}catch(e){el('ruleError').textContent=e.message}};
   picker.showModal()
 }
 function choose(){
   pending=new Set(selected[mode]);year=Number((selected[mode].includes(focused)?focused:selected[mode].at(-1)).slice(0,4));const picker=el('picker');
   picker.innerHTML='<div class=row><h2>选择'+(mode==='week'?'自定义周':'自然月')+'</h2><button data-cancel-picker>取消</button></div><div class=row><button id=prevYear>上一年</button><b id=yearLabel></b><button id=nextYear>下一年</button></div><div class=options id=options></div><div class=row><button id=clearPeriods>清空选择</button><span id=selectedCount></span><button class=primary id=applyPeriods>应用</button></div>';
   el('prevYear').onclick=()=>{year--;list()};el('nextYear').onclick=()=>{year++;list()};
   el('clearPeriods').onclick=()=>{pending.clear();list()};
   el('applyPeriods').onclick=()=>{if(!pending.size)return;selected[mode]=[...pending].sort();picker.close();save()};
   list();picker.showModal()
 }
 function count(){el('selectedCount').textContent='已选 '+pending.size+' 个周期';el('applyPeriods').disabled=!pending.size}
 function list(){
   el('yearLabel').textContent=year+' 年';el('nextYear').disabled=year>=+rule.today.slice(0,4);el('prevYear').disabled=year<=+start(rule.first).slice(0,4);
   const opts=[];let s=start(year+'-01-01');if(s.slice(0,4)!=year)s=add(s,7);if(s<start(rule.first))s=start(rule.first);
   while(+s.slice(0,4)===year&&s<=rule.today){opts.unshift(s);s=add(end(s),1)}
   el('options').innerHTML=opts.map(v=>'<label title="'+esc(rangeTitle(v))+'"'+(v===focused?' aria-current="true"':'')+'><input type=checkbox value="'+v+'" '+(pending.has(v)?'checked':'')+'>'+esc(label(v))+(v<=cutoff()&&(end(v)>cutoff()||end(v)===rule.today)?'<br>截至 '+cutoff():'')+'</label>').join('');
   const optsBox=el('options'),activeOpt=optsBox.querySelector('[aria-current]');
   optsBox.scrollTop=0;
   if(activeOpt)requestAnimationFrame(()=>{
     if(activeOpt.isConnected)optsBox.scrollTop=activeOpt.getBoundingClientRect().top-optsBox.getBoundingClientRect().top+optsBox.scrollTop-optsBox.clientHeight/2+activeOpt.offsetHeight/2
   });
   el('options').onchange=e=>{const t=e.target;if(t.checked)pending.add(t.value);else pending.delete(t.value);count()};count()
 }
 async function refresh(html){
   if(!active()||!el('modules'))return;const id=++requestId;
   const region=el('periodBody');
   if(html){region.inert=true;region.setAttribute('aria-busy','true')}
   const args=new URLSearchParams({mode,shop:scope.value,page,...filter,ao:basis.value,exclude:exclude.value});
   const expected=previousHead===X.ver?X.coverage.previous:X.ver;
   args.set('reportVersion',String(expected));args.set('head',String(X.ver));
   selected[mode].forEach(s=>args.append('start',s));
   try{const data=await api('/compare?'+args);
     if(!active()||requestId!==id||!region.isConnected)return;
     // Commit the matching labels and numbers in a single paint.
     if(html)region.innerHTML=html;
     if(data.reportVersion!==expected)throw Error('报表版本已变化，请刷新');
     editVer=data.editVer;columns=data.periods;returnIssues=data.unresolved||[];last=data.latest;adLast=data.adLast;paint();enterContent(el('modules'))
   }catch(e){
     if(active()&&region.isConnected&&requestId===id){
       if(html)region.innerHTML=html;
       el('modules').textContent=e.message
     }
   }finally{
     if(requestId===id&&region.isConnected){region.inert=false;region.removeAttribute('aria-busy')}
   }
 }
 const nodata='暂无数据',noStock='该周期无库存快照';
 const number=(n,type='money')=>n===null||n===undefined?nodata:type==='pct'?fmt(n*100)+'%':type==='int'?Number(n).toLocaleString('zh-CN'):fmt(n);
 const rate=(v,den)=>den===0?'—':number(v,'pct');
 const cartRate=p=>{
   const {carts,clicks}=p.ad;
   if(carts==null||clicks==null||String(carts).trim()===''||String(clicks).trim()==='')return null;
   return Number.isFinite(+carts)&&+carts>=0&&Number.isFinite(+clicks)&&+clicks>0?+carts/+clicks:null;
 };
 const cartLabel=p=>rate(cartRate(p),p.ad.clicks);
 const dateLabel=p=>label(p.start);
 const legend=(names,palette=colors)=>'<div class=legend>'+names.map((n,i)=>'<span><i style="background:'+palette[i%palette.length]+'"></i>'+esc(n)+'</span>').join('')+'</div>';
 const short=dateLabel;
 let focused='',focusMetric='';
 const current=()=>columns.find(p=>p.start===focused)||columns.at(-1);
 const periodAttr=(i)=>'data-period="'+i+'" aria-pressed="'+(current()===columns[i])+'"';
 const charge=(p,key)=>p.expenses?.lines.find(([name])=>name===key)?.[1];
 const feeNames=()=>[...new Set(columns.flatMap(p=>p.expenses?.lines.map(([name])=>name)||[]))];
 function matrix(rows){
   const sales=page===0;
   const head=columns.map((p,i)=>'<th>'+('<button class="periodKey" '+periodAttr(i)+' title="'+esc(rangeTitle(p.start))+'">' +esc(sales?short(p):dateLabel(p))+'</button>')+(p.until?'<br><small>截至 '+p.until+'</small>':'')+'</th>').join('');
   return '<div class=hscroll><table class="salesMatrix"><thead><tr><th>指标</th>'+head+'</tr></thead><tbody>'+rows.map(([name,get,metric])=>'<tr><td>'+esc(name)+'</td>'+columns.map((p,i)=>{
     const v=get(p),missing=[nodata,noStock,'—'].includes(v);
     const link=typeof v==='string'&&!missing&&!/截至|汇率/.test(name);
     const target=sales?(metric?4:/实际|占比/.test(name)?1:0):page===8&&name==='同期实际销量'?1:0;
     const drill='<button type="button" class="drillLink" data-fold="'+target+'" data-col="'+i+'" title="查看明细" aria-label="'+esc(short(p)+' '+name+' 明细')+'">'+'↘</button>';
     const pick='<button type="button" class="amountKey" '+periodAttr(i)+' data-metric="'+esc(metric||(/实际订单数|实际销量/.test(name)?name:''))+'" title="切换至 '+esc(rangeTitle(p.start))+'">'+esc(v)+'</button>';
     return '<td class="'+(missing?'no':'')+'">'+(link?pick+drill:esc(v))+'</td>'
   }).join('')+'</tr>').join('')+'</tbody></table></div>'
 }
 function scale(values,percent){
   const low=Math.min(0,...values),high=Math.max(0,...values);
   const step0=(high-low||1)/4,unit=Math.pow(10,Math.floor(Math.log10(step0)));
   const step=([1,1.25,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*unit>=step0)||10)*unit;
   const lo=Math.floor(low/step),hi=Math.max(lo+1,Math.ceil(high/step));
   const y=v=>14+158*(hi-v/step)/(hi-lo);
   const ticks=Array.from({length:hi-lo+1},(_,i)=>(lo+i)*step);
   const divisor=!percent&&Math.max(high,-low)>=10000?10000:1;
   const digits=Math.min(7,Math.max(0,1-Math.floor(Math.log10(step*(percent?100:1)/divisor))));
   const label=v=>!v&&!percent?'0':(v*(percent?100:1)/divisor).toLocaleString('zh-CN',{maximumFractionDigits:digits})+(percent?'%':divisor>1?'万':'');
   return {ticks,y,label,has:values.length>0}
 }
 function chartReadouts(host){
   let activeTarget=null;
   function change(target){
     const next=target?.closest?.('.chartHit,[data-share],.wheel circle,.shareLine');
     if(next&&!host.contains(next))return change(null);
     if(next===activeTarget)return;
     const old=activeTarget?.closest('.vizBox');
     if(old){
       old.classList.remove('reading');
       old.querySelectorAll('.feeHover').forEach(node=>node.classList.remove('feeHover'))
     }
     activeTarget=next;
     if(page===0&&host.querySelector('.inspector')){
       const period=columns[next?.dataset.period];
       inspectPeriod(host,period||current(),!!period);
     }
     const box=next?.closest('.vizBox');
     if(!box)return;
     if(next.dataset.readings){
       const p=columns[+next.dataset.period];
       const readout=box.querySelector('.sideReadout');
       readout.innerHTML='<b>'+esc(short(p))+'</b><div>'+JSON.parse(next.dataset.readings).map(([name,v,c])=>
         '<span><i style="background:'+c+'"></i>'+esc(name)+'</span><strong>'+esc(v)+'</strong>').join('')+'</div>'
     }else if(next.dataset.share){
       box.querySelector('.mixValue').textContent=next.dataset.share
     }else{
       for(const item of box.querySelectorAll('[data-fee]'))item.classList.toggle('feeHover',item.dataset.fee===next.dataset.fee)
     }
     box.classList.add('reading')
   }
   host.onpointerover=e=>change(e.target);
   host.onpointerout=e=>change(e.relatedTarget);
   host.onpointercancel=()=>change(null);
   host.onfocusin=e=>{if(e.target.matches(':focus-visible'))change(e.target)};
   host.onfocusout=()=>change(null);
   host.onkeydown=e=>{if(e.key==='Escape')change(null)}
 }
 function graph(title,series,kind='bars',header=''){
   const n=columns.length,expense=kind==='expense',dual=kind==='dual'||expense,lineOnly=kind==='rate';
   const pct=j=>lineOnly||dual&&j===1;
   const palette=dual?['#87afd7','#476899']:lineOnly?['#5379ab']:['#729aca','#b2d2e6','#828ec0'];
   const inks=gradientSet(dual?[['#c3def0','#7fa9d4']]:[['#a9c7ea','#638bc2'],['#d9ebf6','#9dbfda'],['#bcc7ed','#828fbf']]);
   const vals=columns.map(p=>series.map(s=>s[1](p)));
   const axis=scale(vals.flatMap(v=>dual?v.slice(0,1):v).filter(Number.isFinite),lineOnly);
   const right=dual?scale(vals.map(v=>v[1]).filter(Number.isFinite),true):null;
   const x=i=>100*(i+.5)/n+'%';
   const txt=(xx,yy,t,align='middle',dx=0,cls='')=>'<text class="'+cls+'" x="'+xx+'" dx="'+dx+'" y="'+yy+'" text-anchor="'+align+'">'+esc(t)+'</text>';
   let grid='',bars='',lines='',hits='',notes=[];
   if(axis.has)for(const v of axis.ticks){
     const y=axis.y(v);
     grid+='<line class="'+(v?'axis':'zero')+'" x1="0" x2="100%" y1="'+y+'" y2="'+y+'"/>'+txt(0,y+4,axis.label(v),'end',-7)
   }
   if(right?.has)for(const v of right.ticks)grid+=txt('100%',right.y(v)+4,right.label(v),'start',7,'rateAxis');
   columns.forEach((p,i)=>{
     const cx=x(i),values=vals[i],base=axis.y(0),label=short(p);
     let info=[dateLabel(p)+(p.until?' · 截至 '+p.until:'')],readings=[];
     if(kind==='stock'&&p.stock)notes.push(label+' '+(p.stock.pinned?'固定 ':'快照 ')+p.stock.stamp.slice(0,10));
     values.forEach((v,j)=>{
       const a=dual&&j===1?right:axis,missing=v==null;
       const value=!pct(j)?number(v,['stock','count'].includes(kind)?'int':'money')
         :expense?feePercent(v,p.expenses?.positive):rate(v,dual?p.rev:page===8?p.units:series[j][1]===cartRate?p.ad.clicks:p.ad.ctrViews);
       info.push(series[j][0]+' '+value);
       readings.push([series[j][0].replace(/ · (RUB|CNY)$/,''),value,palette[j]]);
       if(missing)return;
       if(pct(j)){
         const prev=vals[i-1]?.[j];
         if(prev!=null)lines+='<line x1="'+x(i-1)+'" x2="'+cx+'" y1="'+a.y(prev)+'" y2="'+a.y(v)+'" stroke="'+palette[j]+'" stroke-width="2.6"/>';
         lines+='<circle cx="'+cx+'" cy="'+a.y(v)+'" r="4.5" fill="'+palette[j]+'" stroke="white" stroke-width="1.8"/>';
       }else{
         const triple=series.length===3,paired=series.length===2&&!dual,w=triple?13:paired?18:29,offset=triple?(j-1)*15-w/2:paired?(j?1.5:-w-1.5):-w/2;
         bars+='<rect class="'+(triple?'barTrip'+j:paired?(j?'barB':'barA'):'barSolo')+'" x="'+cx+'" transform="translate('+offset+' 0)" width="'+w+'" y="'+(Math.min(base,a.y(v))-(v===0?1:0))+'" height="'+Math.max(2,Math.abs(a.y(v)-base))+'" rx="4" fill="'+inks.fill(j)+'"/>';
       }
     });
     if(values.every(v=>v==null))bars+=txt(cx,91,kind==='stock'?'无快照':kind==='dual'&&p.rev===0?'—':nodata);
     else if(dual&&(expense?p.expenses?.positive:p.rev)===0)bars+=txt(cx,184,expense?'占比 —':'毛利率 —','middle',0,'gapLabel');

     hits+='<button type=button class="chartHit" title="'+esc(rangeTitle(p.start))+'" '+periodAttr(i)+' aria-label="'+esc(info.join('，'))+'" data-readings="'+esc(JSON.stringify(readings))+'"><span>'+esc(label)+'</span></button>'
   });
   const min=n*(mode==='week'?58:68);
   return '<div class="vizBox">'+(header||'<div class="vizHead'+(series.length===3?' threeValues':'')+'"><div><h3>'+title+'</h3>'+legend(series.map(s=>s[0]),palette)+'</div><div class="sideReadout" aria-hidden="true"></div></div>')+'<div class="vizScroll"><div class="vizFrame '+(dual?'twoAxis':'')+'" style="--minimum:'+min+'px;--narrow:'+(n*(mode==='week'?40:45))+'px"><svg class="chart" aria-hidden="true" height="210">'+inks.defs+grid+bars+lines+'</svg><div class="hitLayer">'+hits+'</div></div></div>'+(notes.length?'<small class="stockNotes">'+esc(notes.join(' · '))+'</small>':'')+'</div>'
 }
 function composition(){
   const names=[...new Set(columns.flatMap(p=>Object.keys(p.mix)))].sort();
   if(!names.length||scope.value)return '';
   const registry=[...new Set([...(X.items||[]).map(v=>v.s),...names])].sort();
   const palette=names.map(name=>colors[registry.indexOf(name)%colors.length]);
   return '<div class="vizBox shopMix"><div class="mixHead"><h3>各店铺实际销售额占比</h3><div class="mixValue" aria-hidden="true"></div></div>'+legend(names,palette)+columns.map((p,j)=>'<button class="mixline" title="'+esc(rangeTitle(p.start))+'" '+periodAttr(j)+' aria-label="'+esc(rangeTitle(p.start))+'"><span>'+esc(short(p))+'</span>'+(p.sales>0?'<span class=mixbar>'+names.map((name,i)=>{
     const share=100*(p.mix[name]||0)/p.sales;if(!share)return '';
     const tip=esc(name+' '+fmt(share)+'%');return '<b aria-label="'+tip+'" data-share="'+tip+'" style="width:'+share+'%;background:linear-gradient(135deg,'+palette[i]+',color-mix(in srgb,'+palette[i]+' 82%,white));color:'+'#152e4c'+'">'+(share>=13?share.toFixed(1)+'%':'')+'</b>'
   }).join('')+'</span>':p.sales===0?'—':nodata)+'</button>').join('')+'</div>'
 }
 const feeColors=new Map(Object.entries({
   采购成本:'#527ec4',其他:'#718295',平台佣金:'#289f89',成本:'#527ec4',推广费:'#ee9b41',平台费:'#289f89',尾程费:'#926ac8',入库费:'#df6874',收单费:'#89a73f',
   赔偿费:'#bc8044',退仓费:'#3da9cd',仓储费:'#54618f',店铺服务费:'#c869a1',其他费用:'#718295',额外损失:'#ae5343'
 }));
 const feeShare=(p,name)=>{
   const total=p.expenses?.positive,value=charge(p,name);
   return total>0&&Number.isFinite(value)?value/total:null
 };
 const feePercent=(value,total)=>value&&Math.abs(value)<.00005?(value<0?'>−0.01%':'<0.01%'):rate(value,total);
 function openExpense(host,name){
   const source=host.querySelector('.expenseBox');
   const card=document.createElement('dialog');
   card.className='expenseCard';
   card.setAttribute('aria-labelledby','expenseHeading');
   card.innerHTML='<div class="expenseSheet"><div class="expenseTop"><h2 id="expenseHeading">支出构成</h2><span class="expenseDate"></span>'
     +'<div class="focusPeriods" aria-label="支出周期">'+columns.map((p,i)=>'<button class="periodKey" title="'+esc(rangeTitle(p.start))+'" '+periodAttr(i)+' aria-label="'+esc(rangeTitle(p.start))+'">'+esc(short(p))+'</button>').join('')+'</div>'
     +'<button type="button" class="expenseClose" aria-label="关闭支出构成" autofocus>×</button></div>'
     +'<div class="expenseSplit"><div class="expenseLeft"><div class="vizBox expenseBox"></div></div><div class="expenseRight"></div></div></div>';
   const left=card.querySelector('.expenseLeft'),right=card.querySelector('.expenseRight');
   const box=left.querySelector('.expenseBox');
   const select=(selector)=>card.querySelector(selector);
   // The plotted series and the persistent readout use the same period objects.
   function preview(p){
     select('.feePeriod').textContent=short(p);
     select('.feeAmount').textContent=number(charge(p,name));
     select('.feeRatio').textContent=feePercent(feeShare(p,name),p.expenses?.positive)
   }
   function plot(){
     const header='<div class="feeStats"><h3>'+esc(name)+' <small class="feePeriod"></small></h3>'
       +'<div><span>支出金额 · RUB</span><strong class="feeAmount"></strong></div>'
       +'<div><span>占正支出比例</span><strong class="feeRatio"></strong></div></div>';
     right.innerHTML=graph(name,[['支出金额 · RUB',p=>charge(p,name)],['占正支出比例',p=>feeShare(p,name)]],'expense',header)
   }
   function update(rebuildRing,rebuildChart){
     const p=current(),i=columns.indexOf(p);
     select('.expenseDate').title=rangeTitle(p.start);
     select('.expenseDate').innerHTML='<span>'+esc(dateLabel(p))+'</span>'+(p.until?' <span>· 截至 '+esc(p.until)+'</span>':'');
     if(rebuildRing)box.innerHTML=ring(p,true);
     for(const item of box.querySelectorAll('[data-fee]')){
       const selected=item.dataset.fee===name;
       item.classList.toggle('pickedFee',selected);
       if(item.matches('button'))item.setAttribute('aria-pressed',selected)
     }
     if(rebuildChart)plot();
     card.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.period===i));
     preview(p);
     if(card.open)reveal()
   }
   function reveal(){
     const active=box.querySelector('.shareLine.pickedFee');
     if(active){
       const list=active.parentElement;
       if(list.scrollHeight>list.clientHeight){
         const row=active.getBoundingClientRect(),bounds=list.getBoundingClientRect();
         if(row.top<bounds.top||row.bottom>bounds.bottom)list.scrollTop+=(row.top+row.bottom-bounds.top-bounds.bottom)/2
       }
     }
     for(const button of card.querySelectorAll('[data-period][aria-pressed=true]')){
       const scroller=button.closest('.vizScroll,.focusPeriods');
       if(scroller.scrollWidth<=scroller.clientWidth)continue;
       const a=button.getBoundingClientRect(),b=scroller.getBoundingClientRect();
       if(a.left<b.left||a.right>b.right)scroller.scrollLeft+=(a.left+a.right-b.left-b.right)/2
     }
   }
   chartReadouts(left);
   const showHit=target=>{
     const hit=target?.closest?.('.chartHit');
     preview(hit&&right.contains(hit)?columns[+hit.dataset.period]:current())
   };
   right.onpointerover=e=>showHit(e.target);
   right.onpointerout=e=>showHit(e.relatedTarget);
   right.onpointercancel=right.onfocusout=()=>preview(current());
   right.onfocusin=e=>showHit(e.target);
   card.onclick=e=>{
     if(e.target===card||e.target.closest('.expenseClose'))return card.close();
     const period=e.target.closest('[data-period]'),fee=e.target.closest('[data-fee]');
     if(!period&&!fee)return;
     const i=period?+period.dataset.period:columns.indexOf(current());
     const changed=columns[i]!==current(),redraw=!!fee&&name!==fee.dataset.fee;
     if(fee)name=fee.dataset.fee;
     if(!changed&&!redraw)return;
     syncPeriod(host,i,source,name);
     update(changed,redraw)
   };
   card.onclose=()=>{
     card.remove();
     const target=Array.from(source.querySelectorAll('.shareLine')).find(b=>b.dataset.fee===name);
     (target||source.querySelector('.shareLine')||host.querySelector('.focusPeriods [aria-pressed=true]'))?.focus({preventScroll:true})
   };
   update(true,true);
   el('compare').append(card);
   card.showModal();
   reveal()
 }
 function ring(p,inside=false){
   const e=p.expenses;
   const title=inside?'':'<h3>支出构成 <small title="'+esc(rangeTitle(p.start))+'">'+esc(short(p))+' · RUB</small></h3>';
   if(e?.positive==null)return title+'<p class=access>'+(e?'支出数据不完整':'暂无数据')+'</p>';
   const list=e.lines.map(([name,v],id)=>({name,v,color:feeColors.get(name)||['#45b8c1','#bd9644','#997bbb'][id%3]})).filter(r=>Number.isFinite(r.v)&&r.v!==0).sort((a,b)=>b.v-a.v);
   let offset=0,arcs='',legendRows='';
   const ink=gradientSet(list.map(({color})=>[color,color+'c9']));
   for(const [index,{name,v,color}] of list.entries()){
     const ratio=feeShare(p,name),size=v>0?ratio*100:0,pct=esc(feePercent(ratio,e.positive)),tip=esc(name+' '+number(v)+' RUB · ')+pct;
     const data='data-fee="'+esc(name)+'"';
     if(v>0)arcs+='<circle '+data+' cx="90" cy="90" r="73" stroke="'+ink.fill(index)+'" stroke-width="25" fill="none" pathLength="100" stroke-dasharray="'+size+' '+(100-size)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 90 90)"></circle>';
     legendRows+='<button class="shareLine'+(v<0?' creditLine':'')+'" '+(inside?'':'aria-haspopup="dialog" ')+data+' aria-label="'+tip+'"><i style="background:'+color+'"></i><span>'+esc(name)+'</span><span>'+number(v)+'</span><b>'+pct+'</b></button>';
     offset+=size
   }
   const center='<div class="ringCenter">正支出合计<strong>'+number(e.positive)+'</strong></div>';
   return title+'<div class="expenseLayout"><div class="wheel"><svg viewBox="0 0 180 180" aria-hidden="true">'+ink.defs+arcs+'</svg>'+center+'</div><div class="shares">'+(legendRows||'无支出')+'</div></div><div class="offsets"><span>冲减 '+number(e.credit)+'</span>'+(inside?'<strong>净支出 '+number(e.net)+'</strong>':'<button class="netLink" data-fee="">净支出 '+number(e.net)+'</button>')+'</div>'
 }
 function salesValues(p){
   const countMetric=focusMetric==='实际订单数（单）'||focusMetric==='实际销量（件）';
   const extra=countMetric?(focusMetric==='实际订单数（单）'?p.orders:p.units):focusMetric?charge(p,focusMetric):p.expenses?.net;
   const values=[['实际销售额',number(p.sales)],['结算销售额',number(p.rev)],[focusMetric||'净支出',number(extra,countMetric?'int':'money')],['结算毛利润',number(p.profit)],['毛利率',rate(p.margin,p.rev)]];
   return values.map(([name,v],i)=>'<div class="metric'+(focusMetric===name?' accentFee':'')+'"><span>'+esc(name)+(i===2&&focusMetric?'<button class="netLink" data-fee="" title="恢复净支出" aria-label="恢复净支出">×</button>':'')+'</span><strong class="'+(v===nodata?'missing':'')+'">'+esc(v)+'</strong></div>').join('')
 }
 function inspectPeriod(panel,p,preview=false){
   const node=panel?.querySelector('.inspector');
   if(!node||!p)return;
   const fields=[['实际订单数',number(p.orders,'int'),'单'],['实际销量',number(p.units,'int'),'件'],
     ['毛利率',rate(p.margin,p.rev),''],['平均汇率',Number.isFinite(p.quoteMean)?+p.quoteMean.toFixed(4):nodata,''],
     ['销售截至',p.coverage||nodata,''],['汇率截至',p.quoteThrough||nodata,'']];
   node.innerHTML='<h3>周期详情 <span>'+esc(short(p))+'</span></h3><dl>'+fields.map(([label,v,u])=>
     '<div><dt>'+label+'</dt><dd>'+esc(String(v))+(v===nodata||!u?'':' '+u)+'</dd></div>').join('')+'</dl>';
   node.classList.toggle('hovered',preview)
 }
 function salesPanel(){
   const controls='<div class="focusPeriods" aria-label="顶部指标周期">'+columns.map((c,i)=>'<button class="periodKey" '+periodAttr(i)+' title="'+esc(rangeTitle(c.start))+'">'+esc(short(c))+'</button>').join('')+'</div>';
   const top='<header><h2>周期概览 <small>金额单位 RUB</small></h2><span class="summarydate"></span>'+controls+'</header><div class="metricBand salesBand" aria-live="polite"></div>';
   const mix=composition();
   const sales=graph('销售额对比 · RUB',[['实际销售额',c=>c.sales],['结算销售额',c=>c.rev]]);
   const dual=graph('结算毛利润与毛利率',[['结算毛利润 · RUB',c=>c.profit],['毛利率',c=>c.margin]],'dual');
   return '<section class="panel salesPanel">'+top+'<div class="inner vizGrid">'+sales+dual+'<aside class="inspector" aria-label="周期详情"></aside><div class="vizBox expenseBox'+(!mix?' full':'')+'"></div>'+mix+'</div>'
 }
 const focusKey=()=>key()+'.focus';
 function syncPeriod(host,i,anchor=null,metric=focusMetric){
   const p=columns[i];if(!p)return;
   // Anchor to the control being read, even if another open table above shrinks.
   const before=anchor?.getBoundingClientRect().top;
   const changed=p.start!==focused;
   focused=p.start;
   if(localStorage.getItem(focusKey())!==focused)localStorage.setItem(focusKey(),focused);
   const panel=host.querySelector('.panel');
   const summary=panel?.querySelector('.summarydate');
   if(summary)summary.title=rangeTitle(p.start);
   if(summary)summary.textContent=dateLabel(p)+(p.until?' · 截至 '+p.until:'');
   if(panel&&page===0){
     focusMetric=metric;
     panel.querySelector('.salesBand').innerHTML=salesValues(p);inspectPeriod(panel,p);
     const box=panel.querySelector('.expenseBox');
     if(changed||!box.childElementCount)box.innerHTML=ring(p);
     panel.querySelectorAll('.shareLine').forEach(b=>b.setAttribute('aria-pressed',metric===b.dataset.fee));
   }else if(panel&&changed){
     const band=panel.querySelector('.periodMetrics');
     if(band)band.innerHTML=metricBand(+panel.dataset.module)
   }
   host.parentElement.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.period===i));
   for(const box of host.querySelectorAll('.trace[open]'))box.build(i);
   // If a short/empty result reduces the document's scroll range, reserve
   // just the missing space below the final panel until the next selection.
   host.style.paddingBottom='';
   if(anchor?.isConnected){
     const shift=anchor.getBoundingClientRect().top-before;
     const root=document.scrollingElement;
     const gap=Math.ceil(root.scrollTop+shift+root.clientHeight-root.scrollHeight);
     if(gap>0)host.style.paddingBottom=gap+'px';
     const delta=anchor.getBoundingClientRect().top-before;
     if(Math.abs(delta)>.5)window.scrollBy({top:delta,behavior:'instant'})
   }
 }
 function warnings(host,items){
   if(!items.length)return;
   const header=host.querySelector('header'),b=document.createElement('button');
   b.type='button';b.className='warnDot';b.textContent='!';b.setAttribute('aria-label','异常提示');b.setAttribute('aria-expanded','false');
   header.querySelector('h2').after(b);
   const tip=document.createElement('div');tip.className='warnPop';tip.hidden=true;
   tip.id='issueTip';tip.setAttribute('role','tooltip');tip.textContent=items.join('\n');host.append(tip);
   b.setAttribute('aria-describedby',tip.id);
   let timer,sticky=false;
   function close(){clearTimeout(timer);tip.hidden=true;sticky=false;b.setAttribute('aria-expanded','false')}
   function show(){
     clearTimeout(timer);tip.hidden=false;b.setAttribute('aria-expanded','true');
     const r=b.getBoundingClientRect(),space=window.innerHeight-r.bottom-12;
     tip.style.left=Math.max(8,Math.min(r.left-10,window.innerWidth-tip.offsetWidth-12))+'px';
     tip.style.top=(space>=tip.offsetHeight?r.bottom+6:Math.max(8,r.top-tip.offsetHeight-6))+'px'
   }
   function leave(){if(!sticky)timer=setTimeout(close,130)}
   b.onmouseenter=show;b.onfocus=show;b.onmouseleave=leave;b.onblur=close;
   b.onclick=()=>{if(sticky)close();else{sticky=true;show()}};
   tip.onmouseenter=()=>clearTimeout(timer);tip.onmouseleave=leave;
   b.onkeydown=e=>{if(e.key==='Escape')close()};
   b.closeIssue=close;
 }
 const events=typeof reportRoot==='undefined'?document:reportRoot;
 events.addEventListener('scroll',()=>events.querySelector('#modules .warnDot[aria-expanded=true]')?.closeIssue(),{passive:true,capture:true});
 function stockAlerts(s){
   if(!s)return ['该周期无库存快照'];
   const msgs=[];
   if(s.requested==null)msgs.push('供货申请数量缺失，申请中货值暂不可用');
   if(s.transit==null)msgs.push('在途数量缺失，总货值暂不可用');
   if(s.missingPrices?.length)msgs.push('货值单价缺失或重复匹配 · '+s.missingPrices.slice(0,6).join('、')+' 等 '+s.missingPrices.length+' 个 SKU');
   return msgs
 }
 function periodAlerts(host){
   const all=[];
   for(const p of columns){
     const add=t=>all.push(short(p)+' · '+t);
     if(page===0){
       if(p.provisional&&p.profit!=null)add('汇率或推广数据未齐，毛利暂计');
       if(p.rev!==null&&p.profit==null)add('成本或汇率不完整，无法计算毛利润');
       const counts=new Map();
       for(const row of p.problems)counts.set(row[4],(counts.get(row[4])||0)+1);
       for(const [reason,n] of counts)add(reason+'（'+n+' 条）')
     }
     if(page===5){
       if(!p.ad.until)add('未找到该周期推广报表');
       else if(p.ad.until<(p.until||p.end))add('推广报表仅截至 '+p.ad.until);
     }
     if(page===8&&p.unknown)add('有 '+p.unknown+' 件退货类型不明');
     if(page===6)for(const msg of stockAlerts(p.stock))add(msg);
     if(page===10&&p.unassigned?.length)add('未匹配档案 '+p.unassigned.length+' 条，未计入汇总')
   }
   if(page===8&&returnIssues.length)all.push(returnIssues.length+' 条缺少顾客发起时间，未分配周期');
   warnings(host,all)
 }
 const stockHeads='店铺 SKU 品名 在库 在途 申请中 货值单价 在库货值 在途货值 申请中货值 总货值 待上架 买家退回';
 const quantities=[['在库','available'],['在途','transit'],['申请中','requested']];
 const values=[['总货值','totalValue'],['在库货值','onValue'],['在途货值','transitValue'],['申请中货值','requestValue']];
 const stockMatrix=(key)=>[...quantities,...values].map(([name,field],i)=>[name+(i<3?' · 件':' · CNY'),p=>p[key]?number(p[key][field],i<3?'int':'money'):key==='stock'?noStock:nodata]);
 function stockGraphs(key){
   const live=key==='stock';
   const group=(fields)=>fields.map(([name,f])=>[name,p=>p[key]?.[f]]);
   return '<div class="inner vizGrid">'+graph('库存数量 · 件',group(quantities),live?'stock':'count')+graph('总货值 · CNY',[['在库与在途合计',p=>p[key]?.totalValue]],'money')+'</div>'
 }
 function liveInventory(s){
   const metric=(name,v)=>'<div class=metric><span>'+name+'</span><strong class="'+(v===nodata?'missing':'')+'">'+v+'</strong></div>';
   return '<div class="stockBand">'+[...quantities.map(([n,k])=>metric(n+' · 件',number(s[k],'int'))),metric('店铺 SKU 数',s.count),...values.map(([n,k])=>metric(n+' · CNY',number(s[k])))].join('')+'</div><p class="stockRule">总货值＝可售货值＋供货在途货值</p>'+table(stockHeads+' 采集时间',s.lines.map(row=>[...row.map((v,i)=>i<3?v:number(v,i<6||i>10?'int':'money')),stampText(s.collected?.[row[0]]||s.stamp)]))
 }
 function trafficNote(p){
   const c=p.ad.coverage;
   if(!c?.rows||c.pairs===c.rows)return '';
   return '<div class="traffic-note">按已报数据汇总 · 点击率 '+c.pairs+'/'+c.rows+' 行'+(c.pairs?'（'+number(p.ad.ctrClicks,'int')+' 点击 / '+number(p.ad.ctrViews,'int')+' 展示）':'')+'</div>'
 }
 function metricBand(i){
   const p=current();
   if(!p||(i>2&&i!==6))return '';
   if(i===6&&p.storageCost==null)return '<p class=access>该周期暂无计费记录</p>';
   if(i===6)return '<div class=metricBand>'+[['存储费 · RUB',number(p.storageCost)],['计费 SKU 数',number(p.storageSkus,'int')],['仓库数',number(p.storageWarehouses,'int')],['计费记录截至',p.storageThrough||nodata]].map(([k,v])=>'<div class=metric><span>'+k+'</span><strong>'+esc(v)+'</strong></div>').join('')+'</div>';
   const vals=[['广告花费',number(p.ad.a)],['展示量',number(p.ad.views,'int')],['点击量',number(p.ad.clicks,'int')],['点击率',rate(p.ad.ctr,p.ad.ctrViews)],['加购量',number(p.ad.carts,'int')],['加购率',cartLabel(p)]];
   return '<div class="metricBand adMetrics">'+vals.map(([k,v],n)=>'<div class=metric><span>'+k+((i===1?n<3:n===0)?' <small>RUB</small>':'')+'</span><strong class="'+(v===nodata?'missing':'')+'">'+esc(v)+'</strong></div>').join('')+'</div>'+trafficNote(p);
 }
 function panel(i,title,body,extra=''){
   const label=i===3?'库存快照':title;
   return '<section class=panel data-module="'+i+'"><header><h2>'+label+'</h2><span class=summarydate></span>'+extra+'</header><div class=periodMetrics>'+metricBand(i)+'</div>'+body+'</section>'
 }
 let monitor=false;
 let openTrace='';
 function applyView(host){
   host.classList.toggle('monitor-mode',monitor);
   if(!monitor)return;
   const details=[...host.querySelectorAll('.trace')];
   const primary=details.find(box=>box.dataset.name===openTrace)||details.find(box=>box.dataset.name===({0:'订单明细',5:'广告活动',8:'退货与取消明细'})[page]);
   openTrace='';
   if(primary){primary.style.order='-1';primary.open=true;primary.build()}
 }
 function setMonitor(next,reuse){
   if(monitor===next)return;
   monitor=next;
   const host=el('modules');
   if(reuse&&host&&host.querySelector('.trace')){
     paint();
     if(!next)for(const box of host.querySelectorAll('.trace[open]'))box.open=false;
     window.scrollTo(0,0)
   }
 }
 function paint(){
   const saved=localStorage.getItem(focusKey());
   focused=columns.some(p=>p.start===saved)?saved:columns.at(-1).start;
   if(page===0&&focusMetric&&!columns.some(p=>p.expenses))focusMetric='';
   const ads=[['广告花费 · RUB',p=>number(p.ad.a)],['展示量',p=>number(p.ad.views,'int')],['点击量',p=>number(p.ad.clicks,'int')],['点击率',p=>rate(p.ad.ctr,p.ad.ctrViews)],['加购量',p=>number(p.ad.carts,'int')],['加购率',cartLabel],['广告订单量',p=>number(p.ad.orders,'int')],['广告销售额 · RUB',p=>number(p.ad.adSales)],['点击率有效行 / 总行',p=>p.ad.coverage.rows?p.ad.coverage.pairs+' / '+p.ad.coverage.rows:nodata],['推广数据截至',p=>p.ad.until||nodata]];
   const shareRows=page!==0||scope.value?[]:[...new Set(columns.flatMap(p=>Object.keys(p.mix)))].sort().map(shop=>[shop+' · 占比',p=>p.sales===0?'—':p.sales==null||p.mix[shop]==null?nodata:number(p.mix[shop]/p.sales,'pct')]);
   const split=typeof reportRoot!=='undefined'&&[0,5,8].includes(page);
   const detailsOnly=split&&monitor;
   if(detailsOnly)el('modules').replaceChildren();
   if(page===0&&!detailsOnly)el('modules').innerHTML=salesPanel()+matrix([['实际订单数（单）',p=>number(p.orders,'int')],['实际销量（件）',p=>number(p.units,'int')],['实际销售额 · RUB',p=>number(p.sales)],['结算销售额 · RUB',p=>number(p.rev)],['结算毛利润 · RUB',p=>number(p.profit)],['毛利率',p=>rate(p.margin,p.rev)],['净支出 · RUB',p=>number(p.expenses?.net)],...feeNames().map(name=>[name+' · RUB',p=>number(charge(p,name)),name]),['销售记录截至',p=>p.coverage||nodata],['汇率截至',p=>p.quoteThrough||nodata],['平均汇率 · RUB/CNY',p=>p.quoteMean==null?nodata:String(+p.quoteMean.toFixed(8))],...shareRows])+'</section>';
   if(page===5&&!detailsOnly)el('modules').innerHTML=panel(2,'广告数据','<div class="inner vizGrid">'+graph('广告花费 · RUB',[['广告花费',p=>p.ad.a]],'ads')+graph('展示与点击',[['展示量',p=>p.ad.views],['点击量',p=>p.ad.clicks]],'count')+graph('点击率',[['点击率',p=>p.ad.ctr]],'rate')+graph('加购率 · 加购量 ÷ 点击量',[['加购率',cartRate]],'rate')+'</div>'+matrix(ads)+'');
   if(page===6)el('modules').innerHTML=panel(3,'库存数据','<div id=syncMsg class="hint msg" role=status>'+esc(notice)+'</div><p class="stockRule">总货值＝可售货值＋供货在途货值</p>'+stockGraphs('stock')+matrix([...stockMatrix('stock'),['店铺 SKU 数',p=>p.stock?number(p.stock.count,'int'):'—'],['实际快照时间',p=>p.stock?stampText(p.stock.stamp)+(p.stock.pinned?' · 已固定':''):'—']])+'','<small class=push>最近成功同步　'+(last?last.slice(0,19).replace('T',' '):'暂无记录')+'</small><button id=stockSync class=action disabled>离线快照</button>')

   const host=el('modules');
   const chips=host.parentElement.querySelector('.chips');
   chips.onclick=e=>{
     const pick=e.target.closest('[data-period]');
     if(pick)syncPeriod(host,+pick.dataset.period,pick)
   };
   host.onclick=e=>{
     const pick=e.target.closest('[data-period]'),fee=e.target.closest('[data-fee]');
     if(pick)return syncPeriod(host,+pick.dataset.period,pick,pick.dataset.metric??focusMetric);
     if(fee){
       syncPeriod(host,columns.indexOf(current()),fee.closest('.expenseBox,.salesBand'),fee.dataset.fee);
       if(fee.dataset.fee&&fee.closest('.expenseBox'))openExpense(host,fee.dataset.fee);
       return
     }
     const link=e.target.closest('.drillLink');if(!link)return;
     if(split&&!monitor){
       syncPeriod(host,+link.dataset.col);
       const index=Number(link.dataset.fold);
       openTrace=page===0?['SKU 毛利透视','订单明细','经济状况明细','异常核对','SKU 支出明细 · RUB'][index]:page===5?'推广明细':index?'订单明细':'退货与取消明细';
       navigate(-2,page===5?'advertising':page===8&&!index?'returns':'finance');
       return
     }
     const box=host.querySelectorAll('.trace')[page===6&&link.closest('.panel')!==host.querySelector('.panel')?1:+link.dataset.fold];if(!box)return;
     box.open=true;syncPeriod(host,+link.dataset.col);
     const active=box.querySelector('[aria-selected=true]');
     active?.focus({preventScroll:true});box.scrollIntoView({block:'start'});
   };
   function returnEditor(grid,raw,op,version){
     const modal=document.createElement('dialog'),remove=op==='delete';
     modal.className='reverse-detail return-editor';
     const title=remove?'确认删除退货记录':'编辑退货记录';
     modal.setAttribute('aria-label',title);
     modal.innerHTML='<header><strong>'+title+'</strong></header><p>'+esc(raw[1])+' · '+esc(raw[3])+' · SKU '+esc(raw[2])+'<br>货件 '+esc(raw[5])+' · 原表第 '+esc(raw[12])+' 行</p>'+
       '<form>'+(remove?'<p>将从当前母版移除这条记录及该行良品数量，重新计算报表。历史版本保留，Ozon 不受影响。</p>':
       '<label>发起时间<input name="stamp" type="datetime-local" step="1" required></label>'+
       '<label>件数<input name="quantity" type="number" min="1" max="9999999" required></label>'+
       '<label>状态<input name="status" maxlength="150" required></label>'+
       '<label>退货原因（原文）<textarea name="reason" rows="2" maxlength="2000"></textarea></label>'+
       '<label>客户备注<textarea name="note" rows="2" maxlength="4000"></textarea></label>')+
       '<output role="status"></output><div class="return-actions"><button type="button">取消</button><button type="submit" class="'+(remove?'remove':'save')+'">'+(remove?'确认删除':'保存并重算')+'</button></div></form>';
     const form=modal.querySelector('form');
     if(!remove){
       const stamp=raw[0].replace(' ','T');
       for(const [name,value] of Object.entries({stamp:stamp.length===10?stamp+'T00:00:00':stamp,quantity:raw[7],status:raw[8],reason:raw[13],note:raw[10]}))
         form.elements.namedItem(name).value=value??'';
     }
     const result=form.querySelector('output');
     let busy=false;
     modal.oncancel=e=>{if(busy)e.preventDefault()};
     const origin=grid.getRootNode().activeElement;
     modal.onclose=()=>{modal.remove();if(origin?.isConnected)origin.focus({preventScroll:true})};
     form.querySelector('button').onclick=()=>modal.close();
     form.onsubmit=async e=>{
       e.preventDefault();
       if(busy)return;
       const payload={...Object.fromEntries(new FormData(form)),ver:version,op,confirmed:remove?'yes':'',shop:raw[1],sku:raw[2],shipment:raw[5],id:raw[11]||'',row:raw[12]};
       busy=true;
       const controls=form.querySelectorAll('button,input,textarea');
       controls.forEach(b=>b.disabled=true);result.textContent='正在重算并核对母版，请稍候…';
       try{
         await api('/returns/change',payload);
         modal.close();await loadData()
       }catch(err){
         busy=false;controls.forEach(b=>b.disabled=false);result.textContent=err.message
       }
     };
     grid.closest('.traceBody').append(modal);modal.showModal();
   }
   function returnTable(grid,labels){
     const version=editVer;
     grid.classList.add('reverse-table');
     const head=document.createElement('th');head.textContent='操作';grid.tHead.rows[0].append(head);
     for(const tr of grid.tBodies[0].rows){
       const values=Array.from(tr.cells,c=>c.textContent);
       const date=values[0].split(' ');
       if(date.length===2){
         const time=document.createElement('small');time.textContent=date[1];
         tr.cells[0].replaceChildren(date[0],time);
       }
       for(const n of [3,4,8,9]){
         const span=document.createElement('span');
         span.textContent=span.title=values[n];
         if(n===4)span.className=values[n]==='顾客退货'?'reverse-client':'reverse-cancel';
         tr.cells[n].replaceChildren(span);
       }
       const action=document.createElement('button');action.type='button';action.textContent='详情';
       action.setAttribute('aria-label','查看详情 '+values[5]);
       action.onclick=()=>{
         const dialog=document.createElement('dialog');dialog.className='reverse-detail';
         dialog.setAttribute('aria-label','退货与取消详情');
         dialog.innerHTML='<header><strong>退货与取消详情</strong><button type="button">关闭</button></header><dl>'+
           labels.map((label,i)=>'<dt>'+esc(label)+'</dt><dd>'+esc(values[i])+'</dd>').join('')+'</dl>';
         dialog.querySelector('button').onclick=()=>dialog.close();
         dialog.onclose=()=>dialog.remove();
         grid.closest('.traceBody').append(dialog);dialog.showModal()
       };
       const cell=tr.insertCell();cell.append(action);
       tr.cells[7].setAttribute('aria-label',values[7]+' 件');
       if(version){
         const raw=Array.from(tr.cells,c=>c.dataset.raw);
         for(const [op,label] of [['edit','编辑'],['delete','删除']]){
           const button=document.createElement('button');button.type='button';button.textContent=label;
           button.className='row-'+op;button.title=label+' · '+values[5];
           button.onclick=()=>returnEditor(grid,raw,op,version);
           cell.append(button)
         }
       }
     }
   }
   const fold=(title,heads,get)=>{
     const data=columns.map(p=>get(p)||[]);
     const count=data.reduce((n,rows)=>n+rows.length,0);
     const box=document.createElement('details');box.className='trace';box.dataset.name=title;
     box.innerHTML='<summary>'+title+'<span>'+(count?count+' 条':title==='异常核对'?'无异常':'暂无数据')+'</span></summary><div class="traceBody"><div class="traceTabs" role="tablist" aria-label="'+esc(title)+'"></div><div class="traceScope"></div><div role="tabpanel"></div></div>';
     const tabs=box.querySelector('.traceTabs'),panel=box.querySelector('[role=tabpanel]');
     let shown=-1;
     const offsets=new Map();
     box.build=(index=columns.indexOf(current()))=>{
       if(!box.open)return;
       if(!tabs.children.length){
         tabs.innerHTML=columns.map((p,i)=>'<button type=button role=tab title="'+esc(rangeTitle(p.start))+'">'+esc(short(p))+'<small>'+data[i].length+'</small></button>').join('');
         Array.from(tabs.children).forEach((b,i)=>{
           b.onclick=()=>syncPeriod(host,i,tabs);
           b.onkeydown=e=>{
             const dest={ArrowRight:(i+1)%columns.length,ArrowLeft:(i+columns.length-1)%columns.length,Home:0,End:columns.length-1}[e.key];
             if(dest==null)return;e.preventDefault();syncPeriod(host,dest,tabs);tabs.children[dest].focus({preventScroll:true})
           }
         })
       }
       if(shown===index)return;
       const previous=panel.querySelector('.scroll');
       if(previous)offsets.set(shown,{top:previous.scrollTop,left:previous.scrollLeft});
       const pos=offsets.get(index)||{top:previous?.scrollTop||0,left:previous?.scrollLeft||0};
       shown=index;
       const p=columns[index],rows=data[index];
       Array.from(tabs.children).forEach((b,i)=>{b.setAttribute('aria-selected',i===index);b.tabIndex=i===index?0:-1});
       const b=tabs.children[index];
       if(b){
         tabs.style.setProperty('--trace-x',b.offsetLeft+'px');
         tabs.style.setProperty('--trace-w',b.offsetWidth+'px');
         tabs.dataset.pillReady='1';
       }
       if(b.offsetLeft<tabs.scrollLeft||b.offsetLeft+b.offsetWidth>tabs.scrollLeft+tabs.clientWidth)
         tabs.scrollLeft=b.offsetLeft+b.offsetWidth/2-tabs.clientWidth/2;
       box.querySelector('.traceScope').title=rangeTitle(p.start);
       box.querySelector('.traceScope').textContent=dateLabel(p)+(p.until?' · 截至 '+p.until:'')+(page===6&&get(p)===p.stock?.lines&&p.stock?' · 采集 '+stampText(p.stock.stamp):'')+' · '+rows.length+' 条';
       if(page===5)box.querySelector('.traceScope').textContent+=' · 周期加购量 '+number(p.ad.carts,'int')+' · 加购率 '+cartLabel(p);
       panel.setAttribute('aria-label',short(p));
       const labels=heads.split(' ');
       panel.innerHTML=table(heads,rows.map(row=>row.map((x,n)=>labels[n]==='CTR'?number(x,'pct'):x==null||x===''?'暂无数据':typeof x==='number'&&!Number.isInteger(x)?fmt(x):x)),rows);
       if(title==='退货与取消明细')returnTable(panel.querySelector('table'),labels);
       if(box.search)box.search();
       if(box.order)sortTables(panel.querySelector('table'),...box.order);
       const scroller=panel.querySelector('.scroll');
       scroller.scrollLeft=pos.left;scroller.scrollTop=pos.top;
       if(previous&&!quietMotion.matches)scroller.animate([{opacity:.66,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:155,easing:'cubic-bezier(.2,.75,.25,1)'})
     };
     const search=document.createElement('input');
     search.type='search';search.className='line-search';search.placeholder='查找明细';search.setAttribute('aria-label','查找'+title);
     const hits=document.createElement('span');hits.className='search-count';
     const tools=document.createElement('div');tools.className='trace-tools';tools.append(box.querySelector('.traceScope'),search,hits);
     if(title==='退货与取消明细'){
       const toggle=document.createElement('button');toggle.type='button';toggle.textContent='全部列';
       toggle.setAttribute('aria-pressed','false');
       toggle.onclick=()=>{
         const full=panel.classList.toggle('reverse-full');
         toggle.textContent=full?'精简列':'全部列';toggle.setAttribute('aria-pressed',String(full));
         panel.querySelector('.scroll').scrollLeft=0
       };
       tools.append(toggle)
     }
     panel.before(tools);
     box.search=()=>{
       const q=search.value.trim().toLowerCase();
       let n=0;
       for(const row of panel.querySelectorAll('tbody tr')){
         row.hidden=!!q&&!Array.from(row.cells,c=>c.dataset.raw??c.textContent).join(' ').toLowerCase().includes(q);
         if(!row.hidden)n++;
       }
       hits.textContent=q?n+' 条':'';
     };
     search.oninput=box.search;
     box.ontoggle=()=>{if(box.open)box.build()};host.append(box)
   };
   if(page===0&&(!split||monitor)){
     fold('SKU 毛利透视','店铺 SKU 品名 销量 实际销售额 结算量 结算销售额 成本 费用 毛利润',p=>p.skuRows);
     fold('订单明细','处理日期 店铺 SKU 品名 订单号 发货号 状态 数量 金额 原表行',p=>p.orderLines);
     fold('经济状况明细','计费日期 店铺 SKU 品名 计费ID 类型 原始金额 结算取值 取值列 原表行',p=>p.finance);
     fold('异常核对','店铺 区域 行号 SKU 原因 金额 类型',p=>p.problems);
     fold('SKU 支出明细 · RUB','店铺 SKU 品名 成本 入库费 退仓费 仓储费 店铺服务费 推广费 赔偿费 尾程费 收单费 平台费 取消/退款费 其他费用 额外损失',p=>p.expenseRows);
   }
   if(page===5&&!detailsOnly){
     const bar=host.querySelector('header'),info=document.createElement('button');
     info.textContent='广告导入';info.className='push';info.onclick=()=>{
       const last=columns.at(-1),weekly=mode==='week';if(typeof reportRoot!=='undefined'){navigate(3,weekly?last:null);return}navigate(3);
       if(weekly&&last){
         const end=el('dc-end'),start=el('dc-start');
         start.value=last.start;end.value=last.end>rule.today?rule.today:last.end;
         for(const field of [start,end])field.dispatchEvent(new Event('change',{bubbles:true}))
       }
       el('adFetch')?.focus()
     };bar.append(info);
   }
   if(page===5&&(!split||monitor)){
     fold('推广明细','截至 店铺 SKU 品名 工具 花费 展示 点击 原表行 活动ID',p=>p.adLines);
     fold('广告活动','店铺 活动ID 工具 商品数 花费 展示 点击 CTR 有效行 总行',p=>p.campaignRows)
   }
   if(page===6){
     fold('采集快照 · CNY',stockHeads+' 采集时间',p=>p.stock?.lines.map(r=>[...r,stampText(p.stock.collected?.[r[0]]||p.stock.stamp)]));
     if(columns.some(p=>p.bookValues)){
       host.insertAdjacentHTML('beforeend','<section class="panel"><header><h2>母版库存周报</h2></header><p class="stockRule">在库含待上架 · 在途含退回、调拨</p>'+stockGraphs('bookValues')+matrix(stockMatrix('bookValues'))+'</section>');
       fold('母版库存货值 · CNY',stockHeads,p=>p.bookValues?.lines);
       fold('母版库存明细','周末 店铺 SKU 品名 区域 可售 待上架 供货运输 买家退回 调拨 申请中 原表行',p=>p.bookStock)
     }
   }
   if(page===8){
     if(!detailsOnly)host.innerHTML=panel(4,'退货','<div class="inner vizGrid">'+graph('逆向件数',[['顾客退货',p=>p.customer],['取消 / 拒收',p=>p.refused]],'count')+graph('顾客退货率',[['发起件数 / 同期销量',p=>p.customerRate]],'rate')+'</div>'+matrix([['顾客退货（件）',p=>number(p.customer,'int')],['取消 / 拒收（件）',p=>number(p.refused,'int')],['未分类（件）',p=>number(p.unknown,'int')],['母版逆向合计（件）',p=>number(p.returned,'int')],['同期实际销量',p=>number(p.units,'int')],['顾客退货率',p=>rate(p.customerRate,p.units)],['全部逆向件数 ÷ 同期销量',p=>rate(p.returnRate,p.units)]]));
     if(!split||monitor){
     const reasons={
       'Покупатель отказался при вручении: товар не подошел':'签收时拒收，商品不合适',
       'Покупатель отменил заказ: нашел дешевле':'取消订单，找到更低价',
       'Покупатель отменил заказ':'买家取消订单','Покупатель не забрал заказ':'买家未取件',
       'Покупатель отменил заказ: не устроил срок доставки':'取消订单，配送时效不符预期',
       'Товар не работает / брак':'商品故障或瑕疵','Покупатель передумал':'买家改变主意',
       'Покупатель отказался при вручении: недоволен качеством товара':'签收时拒收，不满意商品质量',
       'Упаковка и товар повреждены':'包装与商品受损','Товар поддельный':'买家反馈疑似假货',
       'Покупатель отказался при вручении: в заказе не тот товар':'签收时拒收，商品不符',
       'Не удалось доставить заказ':'无法配送'
     };
     fold('退货与取消明细','发起时间 店铺 SKU 品名 类型 货件编号 退货条码 件数 状态 退货原因 客户备注 退货ID 原表行 原因原文',p=>p.returns.map(r=>{
       const row=r.slice();row.push(r[9]);row[9]=reasons[r[9]]||r[9];return row
     }));
     if(editVer&&returnIssues.length){
       const form=document.createElement('form');
       form.className='dc-fold';
       form.innerHTML='<strong>补录退货发起时间</strong> <select aria-label="退货记录"></select> <input type="datetime-local" required aria-label="自定义发起时间"> <button>保存并重算</button> <output></output>';
       const [select,time,button]=form.elements,out=form.querySelector('output');
       returnIssues.forEach(([shop,id,sku],i)=>select.add(new Option(shop+' · '+id+' · SKU '+sku,i)));
       form.onsubmit=async e=>{
         e.preventDefault();if(button.disabled)return;
         const [shop,id]=returnIssues[select.value];
         button.disabled=true;out.textContent='正在核对退货并重算母版…';
         try{await api('/returns/time',{shop,id,stamp:time.value,ver:editVer});await loadData()}
         catch(err){out.textContent=err.message;button.disabled=false}
       };
       host.append(form)
     }
     if(returnIssues.length)host.insertAdjacentHTML('beforeend','<details class="dc-fold"><summary>缺少发起时间 · 未分配周期（'+returnIssues.length+' 条）</summary>'+table('店铺 退货ID SKU 状态 核对结果',returnIssues.map(([shop,id,sku,state,why])=>[shop,id,sku,({Approved:'已批准',CrmRejected:'已拒绝'})[state]||state,why]))+'</details>');
     }
     if(!split)fold('同期订单明细','处理日期 店铺 SKU 品名 订单号 发货号 状态 数量 金额 原表行',p=>p.orderLines)
   }
   if(page===10){
     host.innerHTML=panel(6,'超时存储','<div class="inner vizGrid">'+graph('超时存储费 · RUB',[['计费金额',p=>p.storageCost]])+'</div>'+matrix([['超时存储费 · RUB',p=>number(p.storageCost)],['计费 SKU 数',p=>number(p.storageSkus,'int')],['仓库数',p=>number(p.storageWarehouses,'int')],['计费记录截至',p=>p.storageThrough||nodata]]));
     fold('超时存储明细','计费日期 店铺 SKU 品名 仓库 付费件数 付费容量（毫升） 金额（RUB） 原表行',p=>p.storageRows);
     if(columns.some(p=>p.unassigned?.length))fold('未匹配商品档案 · 未计入汇总','日期 SKU 仓库 金额（RUB） 原表行',p=>p.unassigned)
   }
   applyView(host);
   syncPeriod(host,columns.indexOf(current()));
   if(!detailsOnly)periodAlerts(host);
   chartReadouts(host)
 }
 const stampText=s=>s?s.split('+')[0].slice(0,23).replace('T',' '):'暂无记录';
 async function liveView(){
   const id=++requestId,region=el('periodBody');
   region.dataset.view=String(page);region.inert=false;region.removeAttribute('aria-busy');
   region.innerHTML='<div id="modules"><section class=panel><header><h2>库存快照</h2><button class="action push" id=stockSync '+(busy?'disabled':'')+'>'+ (busy?'正在同步…':'同步库存')+'</button></header><div class="inner liveStock"><div id=syncMsg role=status>'+esc(notice)+'</div><div id=stockTable>正在读取已保存的库存…</div></div></section></div>';
   el('stockSync').hidden=true;el('stockSync').style.display='none';
   const body=el('stockTable');
   try{
     const data=await api('/inventory/view?'+new URLSearchParams({shop:scope.value,...filter,stamp:liveStamp}));
     if(id!==requestId||!body.isConnected)return;
     const {stamp,stock,stamps,pins}=data;
     if(!stamp){body.innerHTML='<div class="emptyLive">暂无库存快照</div>';return}
     const day=stamp.slice(0,10),pin=pins[day],fixed=pin===stamp;
     const options=stamps.map(t=>'<option value="'+esc(t)+'" '+(t===stamp?'selected':'')+'>'+esc(stampText(t))+(t===stamps[0]?' · 最新':'')+(pins[t.slice(0,10)]===t?' · 已固定':'')+'</option>').join('');
     body.innerHTML='<div class="line snapshotBar"><span>采集时间</span><select id=stockWhen aria-label="采集时间">'+options+'</select><button id=fixStock>'+(fixed?'取消固定':pin?'改为当天快照':'固定为当天快照')+'</button>'+(stamp!==stamps[0]?'<button id=latestStock>返回最新</button>':'')+'</div>'+
        '<p class=stockStatus>'+esc(pin?'当天已固定 '+stampText(pin):'当天按最后一次有效快照统计')+'</p>'+
        (stock?liveInventory(stock):'<div class=emptyLive>当前筛选暂无库存数据</div>');
     if(stock)warnings(el('modules'),stockAlerts(stock));
     el('stockWhen').onchange=e=>{liveStamp=e.target.value;notice='';liveView()};
     if(el('latestStock'))el('latestStock').onclick=()=>{liveStamp='';notice='';liveView()};
     el('fixStock').onclick=async e=>{
       if(pin&&!confirm(fixed?'取消固定，恢复按当天最后一次有效快照统计？':'将 '+stampText(pin)+' 更换为 '+stampText(stamp)+'？'))return;
       e.target.disabled=true;
       try{await api('/inventory/pin',{stamp,previous:pin||'',release:fixed?'1':'0'});notice=fixed?'已取消固定':'已固定 '+stampText(stamp)}
       catch(err){notice=err.message}
       if(page===6&&liveStock)liveView()
     }
   }catch(e){if(body.isConnected)body.textContent=e.message}
 }
 async function syncStock(){
   if(busy)return;busy=true;notice='正在读取授权店铺的当前库存…';el('stockSync').disabled=true;el('stockSync').textContent='正在同步…';el('syncMsg').textContent=notice;
   try{const v=await api('/inventory/sync',{});liveStamp='';notice='已保存 '+v.stores+' 家店铺的当前快照。'}
   catch(e){notice='同步失败 · '+e.message+'。原快照已保留。'}
   finally{busy=false;if(page===6&&active())render()}
 }
 async function ratesPage(){
   const seq=++requestId;
   el('period').textContent='1 CNY 折合 RUB';
   main.innerHTML='<section class="box fxBoard" id="fxBoard">正在读取汇率…</section>';
   const box=el('fxBoard');
   let data;
   try{data=await api('/fx')}catch(e){box.textContent=e.message;return}
   if(page!==11||seq!==requestId)return;
   let day=data.today;
   const days=Object.keys(data.calendar).filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&d<=day).sort().reverse();
   const months=[...new Set(days.map(d=>d.slice(0,7)))];
   const years=[...new Set(days.map(d=>d.slice(0,4)))];
   if(!months.includes(fxMonth)&&!years.includes(fxMonth))fxMonth=day.slice(0,4);
   const annual=fxMonth.length===4;
   const ds=days.filter(d=>d.startsWith(fxMonth)),filled=ds.filter(d=>data.rates[d]!=null);
   const avg=filled.length?filled.reduce((n,d)=>n+Number(data.rates[d]),0)/filled.length:null;
   const rateText=v=>v==null?'—':Number(v).toLocaleString('zh-CN',{minimumFractionDigits:4,maximumFractionDigits:8});
   const last=filled[0],manual=new Set(data.manual);
   const options=years.map(y=>'<option value="'+y+'">'+y+' 全年</option>'+months.filter(m=>m.startsWith(y)).map(m=>'<option>'+m+'</option>').join('')).join('');
   const entry=data.canEdit?
     '<form class="row fxEntry" id=fxEntry><label>日期（北京时间）<input id=fxDay type=date min="1900-01-01" max="'+esc(day)+'" value="'+esc(day)+'" required></label><label>1 CNY 折合 RUB<input type=number inputmode=decimal min="0.00000001" step="0.00000001" id=fxValue required placeholder="1 CNY 折合多少 RUB" value="'+esc(data.rates[day]??'')+'"></label><button type=submit class=primary>保存汇率</button><button type=button id=fxToday>今天</button></form>':
     '<p>今日汇率 · '+esc(day)+'（北京时间）　'+rateText(data.rates[day])+'　仅工作台管理员可录入</p>';
   box.innerHTML='<div class="row spread"><h2>汇率（RUB/CNY）</h2><select id=fxMonth aria-label="汇率范围">'+options+'</select></div>'+
   '<div class="fxStats">'+[['最近录入日',last||'暂无数据'],['最新汇率',rateText(data.rates[last])],[annual?'全年均值':'所选月均值',rateText(avg)],['已录入天数',filled.length]].map(([k,v])=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('')+'</div>'+
   entry+'<div id=fxNote role=status>'+esc(fxBusy?'正在保存…':fxNotice)+'</div>'+
   (data.canEdit?'<details class="dc-fold fxFiles"><summary>Excel 母版与汇率表</summary>'+
   '<p>选择本机母版，导出写入已录汇率的副本。用 Excel 打开并保存以重算公式。母版原件保留在本机。</p>'+
   '<div class=row><button id=fxMaster>选择母版并导出</button><button id=fxTemplate>导出所选期间汇率表</button><button id=fxImport>导回汇率</button></div>'+
   '<p>导回只读取「相关参数」I 列日期、J 列汇率，或「每日汇率」表。空值和公式跳过，销量和云端结算毛利润保持原值。</p>'+
   '<input id=fxFile type=file accept=".xlsx" hidden><div id=fxDiff></div></details>':'')+
   table('日期 业务周 汇率 来源',ds.map(d=>[d,data.calendar[d],rateText(data.rates[d]),manual.has(d)?'手动录入':data.rates[d]==null?'—':'母版']))+
   '<details class=dc-fold><summary>汇率变更记录</summary>'+table('操作时间 日期 原值 新值',data.history.map(([t,d,a,b])=>[stampText(t),d,rateText(a),rateText(b)]))+'</details>';
   const month=el('fxMonth'),note=el('fxNote');
   month.value=fxMonth;
   month.onchange=e=>{fxMonth=e.target.value;fxNotice='';ratesPage()};
   if(!data.canEdit)return;
   const value=el('fxValue'),form=el('fxEntry');
   const date=el('fxDay'),diff=el('fxDiff'),file=el('fxFile');
   const disable=busy=>{box.querySelectorAll('input,button,select').forEach(c=>c.disabled=busy)};
   const revision=d=>data.revisions[d]??data.ledger;
   date.onchange=()=>{day=date.value;value.value=data.rates[day]??'';note.textContent=''};
   el('fxToday').onclick=()=>{date.value=data.today;date.onchange()};
   const fail=e=>{fxBusy=false;fxNotice=e.message;if(box.isConnected){note.textContent=e.message;disable(false)}};
   async function excel(action){
     if(fxBusy)return;
     fxBusy=true;disable(true);note.textContent='正在处理 Excel…';diff.replaceChildren();
     try{
       const helper=await loadExcel();
       if(action==='template')await helper.template(data,fxMonth);
       if(action==='master')await helper.exportMaster(file.files[0],data);
       if(action==='import'){
         const edits=await helper.changes(file.files[0],data);
         if(!edits.length){fail(Error('没有检测到汇率变化'));return}
         diff.innerHTML=table('日期 工作台 Excel',edits.map(r=>[r.day,rateText(data.rates[r.day]),rateText(+r.rate)]))+
           '<button id=fxConfirm class=primary>确认保存 '+edits.length+' 天汇率</button> <button id=fxCancel>取消</button>';
         el('fxCancel').onclick=()=>{diff.replaceChildren();note.textContent=''};
         el('fxConfirm').onclick=async()=>{
           if(fxBusy)return;
           if(edits.length>366){note.textContent='每次最多 366 天，请分年导入';return}
           fxBusy=true;disable(true);
           try{
             const changes=edits.map(r=>({...r,revision:revision(r.day)}));
             const result=await api('/fx/apply',{ledger:data.ledger,changes:JSON.stringify(changes)});
             fxNotice='已保存 '+result.count+' 天汇率';fxBusy=false;
             if(page===11)await ratesPage();
           }catch(e){fail(e)}
         };
       }
       note.textContent=action==='import'?'请核对下方汇率差异，确认后保存':'已生成 Excel 副本';
       fxBusy=false;disable(false);
     }catch(e){fail(e)}
   }
   el('fxTemplate').onclick=()=>excel('template');
   for(const [id,action] of [['fxMaster','master'],['fxImport','import']])el(id).onclick=()=>{
     file.value='';file.onchange=()=>{if(file.files.length)excel(action)};file.click()
   };
   disable(fxBusy);
   form.onsubmit=async e=>{
     e.preventDefault();
     if(fxBusy)return;
     const rate=value.valueAsNumber;
     if(!Number.isFinite(rate)||rate<=0){note.textContent='请输入大于 0 的汇率';return}
     if(rate===data.rates[day]){note.textContent='所选日期汇率未变化';return}
     if(data.rates[day]!=null&&!confirm('将 '+day+' 汇率由 '+rateText(data.rates[day])+' 修改为 '+rateText(rate)+'？'))return;
     fxBusy=true;disable(true);note.textContent='正在保存…';
     try{
       const result=await api('/fx/apply',{day,rate:rate.toFixed(8),revision:revision(day),ledger:data.ledger});
       fxMonth=day.slice(0,7);
       fxNotice=result.day+' 汇率已保存 · 1 CNY = '+rateText(result.rate)+' RUB';
       fxBusy=false;
       if(page===11)await ratesPage();
     }catch(e){
       fxBusy=false;fxNotice=e.message;
       if(box.isConnected){note.textContent=e.message;disable(false)}else if(page===11)ratesPage()
     }
   };
 }
 // The public sample supplies synthetic rows only. It never reads a ledger.
 function sample(periods,unit){
   rule={weekday:0};mode=unit;columns=periods;focused=periods.at(-1).start;focusMetric='';
   const host=el('modules');
   host.innerHTML=salesPanel()+matrix([['实际订单数（单）',p=>number(p.orders,'int')],['实际销量（件）',p=>number(p.units,'int')],['实际销售额 · RUB',p=>number(p.sales)],['结算销售额 · RUB',p=>number(p.rev)],['结算毛利润 · RUB',p=>number(p.profit)],['毛利率',p=>rate(p.margin,p.rev)]])+'</section>';
   host.querySelectorAll('.drillLink').forEach(b=>b.remove());
   host.onclick=e=>{
     const pick=e.target.closest('[data-period]'),fee=e.target.closest('[data-fee]');
     if(pick)syncPeriod(host,+pick.dataset.period,pick,pick.dataset.metric||'');
     else if(fee){
       syncPeriod(host,columns.indexOf(current()),fee,fee.dataset.fee);
       if(fee.dataset.fee&&fee.closest('.expenseBox'))openExpense(host,fee.dataset.fee)
     }
   };
   syncPeriod(host,columns.length-1);chartReadouts(host)
 }
 return {setScope(values){Object.assign(filter,values)},sample,mount,setMonitor,ratesPage,settings,switchMode,choose,drop,syncStock}
})();


// Shared root and authenticated transport. No global handlers or executable HTML attributes.
function mountManagement(initial,openRoute,notifyRegistry,onVersion,signal,upload){
 let X,page=initial,centerTab=2,seq=0;
 const center=()=>[2,3,4].includes(page),analysis=()=>false;
 const fetch=reportRequest,icon=()=>'',sendView=notifyRegistry;
 const warn=v=>'<div class="warn" role="alert">'+esc(v)+'</div>';
 const card=(title,html)=>'<section class="box"><h2>'+esc(title)+'</h2>'+html+'</section>';
 const wrapper=el('bodyContent');
 wrapper.insertAdjacentHTML('afterbegin','<div class="admin-head"><div id="subtabs" class="seg" role="tablist" aria-label="数据中心页签" hidden></div><div id="adminFilters" hidden><select id="cut" aria-label="截止日"></select><select id="mode" aria-label="周期"><option value="0">自然周</option><option value="1">月累计</option></select><select id="scope" aria-label="店铺"></select><select id="basis" aria-label="结算口径"><option value="1">AO · 原表口径</option><option value="0">AH · 需求口径</option></select><select id="exclude" aria-label="取消订单"><option value="0">含取消</option><option value="1">排除取消</option></select></div></div><section id="coverage-notice" aria-live="polite" hidden></section>');
 const scope=el('scope'),mode=el('mode'),basis=el('basis'),exclude=el('exclude'),tabs=el('subtabs');
 const modal=el('modal'),inside=el('inside');
 function show(html){inside.innerHTML=html;modal.showModal();modal.scrollTop=0}
 modal.querySelector('button').onclick=()=>modal.close();
 modal.addEventListener('close',()=>inside.replaceChildren());
 function navigate(i){
  if([2,3,4].includes(i)&&center()){if(page!==i){page=centerTab=i;draw()}return}
  openRoute(i)
 }
 function frame(){
  main.dataset.page=String(page);
  tabs.hidden=!center();el('adminFilters').hidden=page!==2;
  if(center())setSegment(tabs,page-2);
 }
 function draw(){
  if(signal.aborted)return;
  frame();Coverage.display();
  if(page===12){FeeSettings.open();return}
  if(page===7){storesPage();return}
  const issues=X.issues.filter(r=>!scope.value||r[0]===scope.value);
  let h='';
   if(page==2){h+=card('已取消订单 · 合并表原始记录',table('店铺 日期 SKU 行号 金额',X.cancelled.filter(r=>!scope.value||r.s==scope.value).map(r=>[r.s,r.d,r.k,r.i,fmt(r.a)])))+'<br>'+card('待核记录 · 金额保留来源符号',table('店铺 工作表 行号 SKU或货号 原因 金额或库存 类型',issues.map(r=>r.map((v,i)=>i==5?fmt(v):v))))+'<article>'+card('汇率证据 · 原表相关参数',table('公布日 RUB/CNY',Object.entries(X.rates).sort()))+'</article><article>'+card('合并表质量提示 · 全部来源',X.warnings.map(w=>'<p>'+esc(w)+'</p>').join(''))+'</article>'}
 if(page==2){
 const asRows=v=>Array.isArray(v)?v:v&&typeof v==='object'?Object.values(v):[];
 const latest=asRows(X.api?.latest).filter(r=>Array.isArray(r)&&r.length>=4).map(([s,k,t,b])=>[s,k,t,asRows(b).filter(v=>v&&typeof v==='object')]);
 h+='<article>'+card('后台同步 · 最新快照独立于历史报表',latest.length?table('店铺 类型 最近成功 记录数',latest.map(([s,k,t,b])=>[s,k,t,Object.keys(b).length])):'尚无成功记录 · 国际在途未知')+'</article>'+card('同步失败记录',table('来源 类型 时间 原因',asRows(X.api?.errors).filter(Array.isArray)))+card('仓库快照 · 国际在途未知',table('店铺 SKU 仓库 可用 在途字段 供货字段',latest.filter(r=>r[1]=='库存'&&(!scope.value||r[0]==scope.value)).flatMap(([s,k,t,b])=>b.map(v=>[s,v.sku,v.warehouse_id,v.available_stock_count,v.transit_stock_count,v.supply_stock_count]))))+card('退货状态 · 待核实',table('店铺 SKU 件数 状态 变更时间',latest.filter(r=>r[1]=='退货'&&(!scope.value||r[0]==scope.value)).flatMap(([s,k,t,b])=>b.map(v=>[s,v.sku,v.quantity,v.status,v.date]))))}
 if(page==2)h=DataCenter.summary()+'<details class="dc-fold"><summary>对账明细与快照</summary>'+h+'</details>';
 if(page==3)h=DataCenter.form();
 else if(page==4) h=DataCenter.history()+card('版本记录 · UTC',X.versions.map(v=>'<div class=pair>#'+v[0]+'　'+esc(v[1])+'　'+esc(v[2])+'　<a href="/api/report/audit?version='+v[0]+'" target="_blank" rel="noopener">动态核对</a>'+(v[0]==X.ver?'　当前':'<button data-command="undo('+v[0]+')">恢复此版本</button>')+'</div>').join(''))+'<article>'+card('最近操作',table('时间 事件',X.events))+'</article>'
  main.innerHTML=h
 }
 const timers=new Set();
 function setTimeout(fn,ms){
  if(signal.aborted)return;
  const id=window.setTimeout(()=>{timers.delete(id);if(!signal.aborted)fn()},ms);
  timers.add(id);return id
 }
 signal.addEventListener('abort',()=>{page=-1;timers.forEach(clearTimeout);if(modal.open)modal.close()},{once:true});
 async function loadData(skip=false){
  const request=++seq;
  try{
   const q=new URLSearchParams({m:mode.value,ao:basis.value,end:el('cut').value,exclude:exclude.value});
   const r=await fetch('/data?'+q);
   if(!r.ok)throw Error('读取失败，请重试');
   const data=await r.json();
   if(request!==seq||signal.aborted)return;
   if(X&&X.ver!==data.ver)onVersion();
   X=data;
   for(const field of [basis,exclude]){field.hidden=!!X.publication.issue;if(field.hidden)field.value='1'}
   el('cut').replaceChildren(...X.periods.map(v=>new Option(v,v)));el('cut').value=X.end;
   const shop=scope.value;
   scope.replaceChildren(new Option('全部店铺',''),...Array.from(new Set(X.items.map(p=>p.s)),v=>new Option(v,v)));scope.value=shop;
   if(skip==='preserve-upload'&&page===3){Coverage.display();return}
   if(skip!==true||page!==12)draw()
  }catch(e){if(!signal.aborted&&seq===request)main.innerHTML=warn(e.message)+'<button data-command="reload()">重试</button>'}
 }
 async function act(op,f=new FormData()){f.set('op',op);f.set('csrf',csrf);let r=await fetch('/action',{method:'POST',body:f});if(r.redirected)return location.reload();if(r.status==413)throw Error('本次上传超过 64 MB');let v=await r.json();if(v.error)throw Object.assign(Error(v.error),{problems:v.problems});return v}
async function undo(i){if(confirm('恢复批次 #'+i+' 的全部数据？当前版本仍会保留。')){let f=new FormData();f.set('id',i);await act('undo',f);el('cut').innerHTML='';loadData()}}
let storeList=[],storesRequest=0;
const removalText='此操作仅停止系统使用该店铺的凭据，不等于在 Ozon 撤销密钥。历史数据仍会保留，其他店铺不受影响。';
async function storeApi(form){
 let config={};if(form){form.set('csrf',csrf);config={method:'POST',body:form}}
 const response=await fetch('/admin/stores',config);
 if(response.redirected){location.reload();throw Error('请重新登录')}

 if(!response.headers.get('content-type')?.includes('application/json'))throw Error('请求失败，请稍后重试')
 const data=await response.json();if(!response.ok)throw Error(data.error||'请求失败');
 if(form)sendView('ops-registry');
 return data.stores
}
async function storesPage(){
 const id=++storesRequest;main.innerHTML='<p>正在读取店铺…</p>';
 try{const rows=await storeApi();if(page!==7||id!==storesRequest)return;storeList=rows;showStores()}
 catch(e){if(page===7)main.innerHTML=card('店铺管理',warn(e.message))}
}
function showStores(message=''){
 if(page!==7)return;
 const rows=storeList.map((r,i)=>{
   const api=(isAd)=>{
     const enabled=isAd?r.performance:r.configured,verified=isAd?r.perfVerified:r.verified;
     const status=!enabled?'未配置':verified?'已验证可用':'已填写凭据';
     const result=enabled?[isAd?r.perfResult:r.result,isAd?'':r.checked].filter(Boolean).join(' · '):'';
     const label=isAd?'Performance API':'Seller API';
     return '<td data-label="'+label+'"><div class="keyCell"><span class="keyState '+(!enabled?'empty':verified?'verified':'filled')+'">'+status+'</span>'
       +'<div class="keyButtons"><button data-command="editStore('+i+','+isAd+')" title="'+esc(r.name)+' · '+label+'">'+(enabled?'更换':'配置')+'</button>'
       +(enabled?'<button class="danger" data-command="removeStore('+i+','+isAd+')">移除配置</button>':'')+'</div></div>'
       +(result?'<small>'+esc(result)+'</small>':'')+'</td>'
   };
   const source=r.inventory&&r.operations?'库存与运营':r.inventory?'库存档案':r.operations?'运营档案':'新店铺';
   return '<tr><td><div class="storeIdentity"><span aria-hidden="true">'+esc(r.name.slice(0,1).toUpperCase())+'</span><div><b>'+esc(r.name)+'</b><small>'+r.skus+' 个 SKU · '+source+'</small></div></div></td>'
     +api(false)+api(true)+'<td><button class="danger dropShop" data-command="removeStore('+i+',false,true)">删除店铺</button></td></tr>'
 }).join('');
 main.innerHTML='<section class="box registry"><div class="row spread"><h2>统一 API 配置 <small>'+storeList.length+' 家店铺</small></h2><button class=primary data-command="editStore(-1)">'+icon('plus')+'新增店铺</button></div><p role=status id=storeNotice>'+esc(message)+'</p><div class=scroll><table><thead><tr><th>店铺名称</th><th>Seller API</th><th>Performance API</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>'
}
function editStore(i,ad=false){
 const item=storeList[i],create=i===-1;
 show('<h2>'+(create?'新增店铺':(ad?'Performance API · ':'Seller API · ')+esc(item.name))+'</h2><form class=credential id=credentials autocomplete=off><label>店铺名称<input name=name required maxlength=80 '+(create?'':'readonly')+' value="'+esc(item?.name||'')+'"></label><label>'+(ad?'Client ID':'Client-Id')+'<input name=client_id '+(ad?'maxlength=512':'inputmode=numeric pattern="[0-9]+" maxlength=30')+' autocomplete=off '+(create?'':'required')+'></label><label>'+(ad?'Client Secret':'Api-Key')+'<input name=api_key type=password autocomplete=new-password maxlength=512 '+(create?'':'required')+'></label><small>'+(create?'可以先添加店铺，稍后配置两项凭据。':'更换时请重新填写两项凭据。')+' 凭据在云端加密保存，保存时不请求 Ozon。</small><p role=alert id=storeError></p><button class=primary>保存</button></form>');
 const form=el('credentials');form.onsubmit=async e=>{
 e.preventDefault();const data=new FormData(form);data.set('op',create?'create':ad?'perf-save':'save');
 const btn=form.querySelector('button');btn.disabled=true;
 try{storeList=await storeApi(data);modal.close();showStores('店铺信息已保存。')}
 catch(e){if(el('storeError'))el('storeError').textContent=e.message}
 finally{form.elements.api_key.value='';btn.disabled=false;data.delete('api_key');data.delete('client_id')}
 }
}
async function testStore(i,button,ad=false){
 const data=new FormData();data.set('op',ad?'perf-test':'test');data.set('name',storeList[i].name);
 button.disabled=true;button.textContent='测试中…';
 try{storeList=await storeApi(data);showStores()}
 catch(e){showStores(e.message)}
}
function removeStore(i,ad=false,del=false){
 const name=storeList[i].name;
 show('<h2>'+(del?'删除店铺「'+esc(name)+'」并停用两套凭据？':'移除「'+esc(name)+'」的 '+(ad?'Performance':'Seller')+' 配置？')+'</h2><p>'+removalText+'</p><div class=row><button data-command="modal.close()">取消</button><button class="primary remove" id=confirmRemove>确认'+(del?'删除店铺':'移除')+' </button></div><p id=storeError role=alert></p>');
 el('confirmRemove').onclick=async e=>{
 const btn=e.currentTarget;btn.disabled=true;
 const data=new FormData();data.set('op',del?'delete':ad?'perf-remove':'remove');data.set('name',name);data.set('confirm',name);
 try{storeList=await storeApi(data);modal.close();showStores(del?'店铺已删除，历史保留。':'已移除所选接口凭据。')}catch(e){btn.disabled=false;if(el('storeError'))el('storeError').textContent=e.message}
 }
}


const Coverage=(()=>{
  let saved=null,timer=0;
  const move=(s,n)=>new Date(Date.parse(s)+n*86400000).toISOString().slice(0,10);
  function values(a,b){
    if(!saved||saved[1]>X.publication.today)saved=[a,b];
    return saved
  }
  function set(a,b){
    saved=[a,b];
    if(!el('dc-start'))return;
    el('dc-start').value=a;el('dc-end').value=b;describe()
  }
  function preset(n){
    const today=X.publication.today;
    let a=today,b=today;
    if(n===7)a=move(today,-6);
    if(n===30)a=move(today,-29);
    if(n===1)a=today.slice(0,7)+'-01';
    if(n===-1){b=move(today.slice(0,7)+'-01',-1);a=b.slice(0,7)+'-01'}
    set(a,b);el('dc-start').dispatchEvent(new Event('change',{bubbles:true}))
  }
  function describe(){
    if(!el('dc-start'))return;
    const a=el('dc-start'),b=el('dc-end'),today=X.publication.today;
    a.max=b.max=today;
    const valid=a.value&&b.value&&a.value<=b.value&&b.value<=today;
    if(valid)saved=[a.value,b.value];
    const span=el('cover-span');
    if(!span)return;
    const x=X.bizCalendar?.[a.value],y=X.bizCalendar?.[b.value];
    const week=x&&y?(x===y&&a.value.slice(0,4)===b.value.slice(0,4)?x:x+' – '+y):'';
    span.textContent=valid?[week,((Date.parse(b.value)-Date.parse(a.value))/86400000+1)+' 天'].filter(Boolean).join(' · '):'请检查覆盖日期';
    span.classList.toggle('bad',!valid)
  }
  function controls(){
    return '<div class="coverage-tools">'+[[0,'今天'],[7,'近 7 天'],[30,'近 30 天'],[1,'本月'],[-1,'上月']].map(([n,name])=>'<button type="button" data-run data-command="Coverage.preset('+n+')">'+name+'</button>').join('')+'<strong id="cover-span"></strong></div>'
  }
  function display(){
    clearTimeout(timer);
    const box=el('coverage-notice'),r=X?.coverage;
    const show=!!(r?.canCheck&&(center()||r.status!=='ok'));
    box.hidden=!show;
    if(!show){box.replaceChildren();return}
    const pending=r.status==='checking',issues=r.problems||[],count=issues.length;
    const title=!r.current?'数据已修改，需重新核查':pending?'已更新，正在核查':count?'已更新 · '+count+' 项待核查':'已更新 · 核查通过';
    const detail=issues.join(' ');
    const links=(/计费类型未匹配/.test(detail)?FeeSettings.link:'')+(/汇率/.test(detail)?'<button type="button" data-command="navigate(11)">修改汇率</button>':'');
    const actions=(pending?'':'<button type="button" data-command="Coverage.review(this)">重新核查</button>')+
      (count&&r.current?'<button type="button" data-command="DataCenter.resume('+r.hist+',this)">调整来源</button>':'')+
      (r.current&&!pending&&r.previous!==r.ver?'<button type="button" data-command="Coverage.restore(this)">回退至 #'+r.previous+'</button>':'');
    box.className='coverage-notice '+(count||!r.current?'attention':pending?'pending':'passed');
    const result=center()&&r.details?.length?'<details><summary>查看覆盖前后数据</summary>'+table('区域 范围 旧行 新行 旧额 新额',r.details)+'</details>':'';
    box.innerHTML='<div class="coverage-head"><div><strong>'+esc(title)+'</strong><span>'+esc(r.start+' 至 '+r.end)+' · #'+r.ver+'</span></div><div class="row">'+links+actions+'</div></div>'+
      result+(count?'<details><summary>查看异常明细</summary><ol class="dc-issues">'+issues.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol></details>':'')+'<div class="coverage-message" role="status"></div>';
    if(parent!==window&&!center()){
      const fold=document.createElement('details'),caption=document.createElement('summary');
      caption.textContent=pending?'核查中':count?count+' 项待核查':'重新核查';
      fold.append(caption,...box.childNodes);
      box.replaceChildren(fold);
      box.classList.add('compact-review');
    }
    if(pending){
      timer=setTimeout(async()=>{
        try{
          const res=await fetch('/update/review',{cache:'no-store'});
          if(!res.ok||res.redirected)return;
          const data=await res.json();
          if(X.coverage===r&&data.review?.hist===r.hist){
            if(data.review.status==='checking')timer=setTimeout(display,1800);
            else{X.coverage=data.review;display()}
          }
          else if(X.coverage===r)await loadData()
        }catch{if(X.coverage===r)display()}
      },2000)
    }
  }
  async function review(btn){
    const r=X.coverage;btn.disabled=true;btn.textContent='正在核查…';
    const body=new FormData();
    for(const [k,v] of Object.entries({csrf,hist:r.hist,ver:X.ver}))body.set(k,v);
    try{
      const res=await fetch('/update/review',{method:'POST',body});
      if(res.redirected)return location.reload();
      const data=await res.json();if(!res.ok)throw Error(data.error);
      if(X.coverage===r){X.coverage=data.review;display()}
    }catch(e){btn.disabled=false;btn.textContent='重新核查';el('coverage-notice').querySelector('.coverage-message').textContent=e.message}
  }
  async function restore(btn){
    const r=X.coverage;
    if(!r?.current||r.ver!==X.ver||!confirm('将网页与母版一起恢复到覆盖前版本 #'+r.previous+'？本次覆盖记录仍保留在历史批次中。'))return;
    btn.disabled=true;
    const body=new FormData();body.set('id',r.previous);body.set('expected',X.ver);
    try{await act('undo',body);el('cut').innerHTML='';await loadData()}
    catch(e){btn.disabled=false;el('coverage-notice').querySelector('.coverage-message').textContent=e.message}
  }
  return {values,set,preset,describe,display,controls,review,restore}
})();

const DataCenter=(()=>{
  let stage=null, planToken=null, loading=false;
  const reportNames=['订单详情','库存管理','经济状况','超时存储费','周推广','月推广','按订单推广','退货详情'];
  const label=j=>reportNames[j]||'未知类型';
  const heading=(title,text)=>`<div class="dc-title"><h2>${esc(title)}</h2><span>${esc(text)}</span></div>`;
  const fold=(title,body,open=false)=>`<details class="dc-fold" ${open?'open':''}><summary>${esc(title)}</summary>${body}</details>`;
  const dateField=(id,text,value)=>`<label>${esc(text)} <input type="date" id="${id}" aria-label="${esc(text)}" value="${esc(value)}" required></label>`;
  const note=t=>`<p class="dc-note">${esc(t)}</p>`;
  const check=(id,t,disabled=false)=>`<label class="dc-check"><input type="checkbox" id="${id}" ${disabled?'disabled':''}>${esc(t)}</label>`;
  const stats=a=>table('区域 业务周 行数 核对结果 金额或库存',a.stats);
  const sourceTable=a=>table('报表 来源 状态 读取 有效 过滤零费用 覆盖期间 财务店铺',a.sources.map(s=>[label(s.j),s.fn,s.status,s.count,s.valid,s.zero,s.period.join(' 至 '),s.j===2&&s.valid?s.shop||'待确认':'—']));
  const adTable=a=>!a.ads.length?'':fold('推广费用核对 · 周月独立',table('报表 期间 普通行 普通费用 SKU0行 SKU0费用 总费用 SKU0销售额 件数 展现 点击 加购 CTR',a.ads),true);
  const auditContent=a=>{
    const h=a.storage;
    return (h?`<div class="dc-metrics">${[['分仓明细',h[0]+' 条'],['日 SKU',h[1]+' 个'],['仓储费',fmt(h[2])+' ₽'],['跳过重复',h[3]+' 条 · '+fmt(h[4])+' ₽']].map(([k,v])=>`<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>`:'')+
    (a.actions||[]).map(note).join('')+
    (a.conflicts.length?fold('分仓冲突 · 这些日 SKU 保留原值',table('日期及SKU 仓库 原数量与金额 新数量与金额',a.conflicts),true):'')+
    (a.pending.length?fold('财务暂存 · '+a.held+' 行未写入',table('店铺 业务周 计费日期 暂存行 暂存额 历史行 历史额',a.pending),true):'')+
    adTable(a)+(a.zero.length?fold('推广SKU0统计 · 仅单列核对',table('类型 期间 工具 活动ID 费用 推广销售额 件数 展现 点击 加购 来源 原行号',a.zero)):'')+
    (a.daily.length?fold('仓储日结 · 与分仓明细不重复计费',table('日期 SKU 分仓数 金额₽',a.daily)):'')+
    fold('本批来源与业务周',stats(a)+sourceTable(a))+(a.warnings.length?fold('校验提示 · '+a.warnings.length,a.warnings.map(note).join('')):'');
  };
  function exceptions(a){
    if(!a)return '';
    const alerts=[...new Set([...(a.warnings||[]),...(a.exceptions||[])])],g=a.gaps||[];
    const problems=g.length+alerts.length+(a.blocked?.length||0);
    if(!problems)return '';
    return fold('异常核对 · '+problems,(a.blocked?.length?warn('已暂停 '+a.blocked.map(label).join('、')):'')+(g.length?table('店铺 区域 原因',g):'')+alerts.map(note).join(''),!!g.length);
  }
  function overview(p){
    if(!p.issue)return '';
    const rows=[0,7,2].map(j=>p.totals[j]);
    return card(p.issue.replace('_',' ')+'　截至 '+p.end,
      '<div class="dc-metrics">'+rows.map(([name,count,total,unit])=>'<div><span>'+esc(name)+' · '+count+' 行</span><b>'+(total==null?'暂无数据':fmt(total)+' '+unit)+'</b></div>').join('')+'</div>'+
      fold('六表核对',table('区域 行数 金额或数量 单位',p.totals.map(r=>[r[0],r[1],r[2]??'暂无数据',r[3]]))));
  }
  function summary(){
    const a=X.audit;
    return overview(X.publication)+exceptions({...a,exceptions:X.publication.exceptions})+(a?.controls?fold('分店财务',table('店铺 行数 净额₽',a.controls)):'')+(a?fold('批次详情',auditContent(a)):'');
  }
  function history(){
    if(!X.archives.length)return '';
    return card('来源与核对记录',X.archives.map(([id,stamp,ver,title])=>`<div class="dc-history"><div><b>${esc(title)}</b><span>${esc(stamp)} UTC · 版本 #${ver}</span></div><div class="row">${X.originals.includes(id)?`<button class="primary" data-command="DataCenter.download('original',this,${id})">导出原表</button>`:''}<button data-command="DataCenter.download('audit',this,${id})">核对表</button><button data-command="DataCenter.download('merged',this,${id})">合并表</button><button data-command="DataCenter.resume(${id},this)">继续核对</button></div></div>`).join(''));
  }
  function form(){
    stage=null;
    queueMicrotask(()=>{Coverage.describe();watch(true);lastUpload()});
    const {today}=X.publication;
    let next=X.publication.next || {start:today,end:today};
    if(next.start>today){
      // The last day of an open week can be updated again until midnight.
      const first=new Date(Date.parse(today)-6*86400000).toISOString().slice(0,10);
      next={start:first,end:today,week:X.bizCalendar[today],issue:X.publication.issue}
    }
    const [start,selectedEnd]=Coverage.values(next.start,next.end<today?next.end:today);
    return `<section class="box dc-import"><div class="dc-title"><h2>按日期覆盖更新</h2><button type="button" title="当前版本 · 全部店铺和已同步周期 · Excel" data-command="DataCenter.download('current',this)">导出云端账本</button></div>
      <div id="export-status" role="status" aria-live="polite"></div>
      <form id="dc-upload" >
      ${Coverage.controls()}
      <div class="dateRange">${dateField('dc-start','覆盖开始',start)}${dateField('dc-end','覆盖结束',selectedEnd)}</div><div class="row"><button type="button" class="primary" data-run data-command="DataCenter.startJob('all')">覆盖销售、退货和广告</button><button type="button" data-run data-command="DataCenter.startJob('seller')">仅覆盖销售与退货</button><button id="adFetch" type="button" data-run data-command="DataCenter.startJob('ads')">仅覆盖广告</button></div>
      <p id="dc-status" role="status">${X.publication.end?'当前版本截止 '+esc(X.publication.end):''}</p>
      <div id="updateTask" aria-live="polite"></div><details class="dc-fold" id="dc-more"><summary>上传原始报表</summary>
      <div id="dc-last" hidden><button type="button" id="dc-reread">重新读取上次上传</button><span></span></div>
      <p id="dc-manual-note" class="dc-note" hidden>可独立选日期、上传和预览。API 更新后按新版本确认写入。</p>
      <div id="dc-file-progress" role="status" hidden><progress aria-label="报表上传进度" max="100"></progress> <span></span></div>
      <div class="row"><input type="file" aria-label="来源文件" name="file" multiple required accept=".xlsx,.csv"><button id="dc-read" class="primary">读取并核对</button></div>
      ${X.hasBase?'':'<label>W51 母版<input type="file" id="dc-base" accept=".xlsx"></label>'}</details>
      </form></section><div id="dc-stage"></div>`;
  }
  let timer=0,monitor=0,posting=false,apiBusy=false,seenRun=null;
  function syncWriteButton(){
    const btn=el('dc-confirm');
    if(!btn||btn.dataset.saving)return;
    const stale=planToken&&Number(btn.dataset.base)<Number(btn.dataset.latest||0);
    btn.disabled=apiBusy;
    btn.textContent=apiBusy?'等待 API 批次写入':stale?'按新版本重新预览':btn.dataset.label
  }
  function busyJob(flag){
    apiBusy=flag;
    reportRoot.querySelectorAll('#dc-upload [data-run]').forEach(b=>b.disabled=flag||loading);
    reportRoot.querySelectorAll('#cover-span').forEach(s=>s.parentElement.querySelectorAll('[data-run]').forEach(b=>b.disabled=loading));
    if(el('dc-reread'))el('dc-reread').disabled=loading;
    const msg=el('dc-manual-note');
    if(msg)msg.hidden=!flag;
    syncWriteButton()
  }
  function problems(errors){
    if(!errors?.length)return '';
    return fold('查看异常明细 · '+errors.length,
      '<ol class="dc-issues">'+errors.map(msg=>'<li>'+esc(msg)+'</li>').join('')+'</ol>')
  }
  function repairLinks(text,ready=false){
    let h='';
    if(!ready&&/计费类型未匹配|计费类型未映射/.test(text))h+=FeeSettings.link;
    if(/汇率|日历报价/.test(text))h+='<button type="button" data-command="navigate(11)">修改汇率</button>';
    if(/授权|凭据|密钥|401|403|店铺配置/.test(text))h+='<button type="button" data-command="navigate(7)">检查店铺授权</button>';
    if(/SKU|历史成本|毛利润/.test(text))h+='<button type="button" data-command="DataCenter.download(\'current\',this)">导出云端账本</button>';
    return h
  }
  function paused(box,job){
    const type={all:'销售、退货和广告',seller:'销售与退货',ads:'广告'}[job.kind];
    const reason=job.feesReady?'计费映射已补齐，待重新校验':job.msg;
    const options=job.canResume?
      '<button type="button" data-run class="primary" data-op="retry">继续覆盖并核查</button><button data-run type="button" data-op="adjust">调整来源与范围</button>':'';
    const title=job.superseded?'旧批次已有新版数据':'同步暂停';
    const links=job.superseded?'':repairLinks([job.msg,...(job.problems||[])].join(' '),job.feesReady);
    const remaining=(job.problems||[]).filter(x=>!job.feesReady||!x.includes('计费类型未匹配'));
    const detail=(remaining.length>1||job.feesReady||remaining[0]?.length>210)?problems(remaining):'';
    box.innerHTML='<section class="dc-repair"><div class="dc-repair-title"><strong>'+title+'</strong><span>'+esc(type+' · '+job.start+' 至 '+job.end)+'</span></div>'+
      (job.superseded?fold('查看之前的报错',note(reason)):note(reason)+detail)+
      '<div class="row">'+links+options+'<button type="button" data-run data-op="fresh">重新拉取原日期</button><button type="button" data-run data-op="upload">上传更正报表</button></div>'+
      '<div role="status" class="dc-feedback"></div></section>'+
      (job.steps?.length?fold('分店进度',table('店铺与来源 状态',job.steps)):'');
    const info=box.querySelector('.dc-feedback');
    const dates=()=>Coverage.set(job.start,job.end);
    for(const btn of box.querySelectorAll('[data-op]'))btn.onclick=async()=>{
      if(posting||loading)return;
      const op=btn.dataset.op;
      if(op==='fresh')return startJob(job.kind,job);
      if(op==='upload'&&(!job.canResume||stage?.repair)){
        if(stage&&!stage.repair&&!confirm('切换至原批次日期，当前未保存预览将清除。继续？'))return;
        if(!stage?.repair)reset({target:{name:'date'}});
        dates();el('dc-more').open=true;el('dc-upload').querySelector('[name=file]').focus();return
      }
      if(op==='retry'&&stage&&!confirm('继续校验将使用原始缓存，不含下方调整。要保留调整，请取消并使用「预览写入差异」。继续？'))return;
      if(op==='retry'&&!confirm(job.start+' 至 '+job.end+' · '+type+'\n使用原批次覆盖母版与网页后再核查，不会重新请求 Ozon。'))return;
      clearTimeout(timer);++monitor;posting=true;busyJob(true);
      const body=new FormData();body.set('csrf',csrf);body.set('run',job.run);body.set('head',job.head);
      info.textContent=op!=='retry'?'正在恢复已读取的来源…':'正在恢复校验…';
      try{
        if(op!=='retry'){
          const draft=await act('repair-stage',body);
          if(!box.isConnected)return;
          render(draft);info.textContent='已恢复原批次，可补传更正报表或调整下方范围。';
          el('dc-more').scrollIntoView({block:'start'});
          if(op==='upload')el('dc-upload').querySelector('[name=file]').focus();
          return
        }
        const res=await fetch('/update/resume',{method:'POST',body});
        if(res.redirected)return location.reload();
        const result=await res.json();
        if(!res.ok)throw Error(result.error||'未能恢复，请刷新后重试');
        if(box.isConnected){dates();stage=null;el('dc-stage').replaceChildren();el('dc-more').open=false}
        posting=false;watch()
      }catch(err){info.textContent=err.message}
      finally{posting=false;busyJob(false)}
    }
  }

  async function startJob(kind,previous=null){
    if(loading||posting)return;
    const a=previous?.start||el('dc-start').value,b=previous?.end||el('dc-end').value;
    if(!a||!b||b<a||b>X.publication.today){el('dc-status').textContent='请检查日期，结束日不能晚于今天';return}
    const what={seller:'销售与退货',ads:'广告',all:'销售、退货和广告'}[kind];
    if(!confirm(a+' 至 '+b+' · '+what+'\n从 Ozon 读取并覆盖，更新后核查。可回退至 #'+X.ver+'。'+(kind==='seller'?'':'\n周、月推广按累计报表更新，更晚的快照保留。')))return;
    Coverage.set(a,b);
    window.dispatchEvent(new CustomEvent('ozon:report',{detail:{kind,start:a,end:b}}));
  }
  function meter(box,job){
    const p=job.progress;
    if(!p)return;
    let root=box.querySelector('.batchProgress');
    if(!root){
      root=document.createElement('section');
      root.className='batchProgress';
      root.innerHTML='<div class="bp-head"><strong></strong><b></b></div><div class="bp-track" role="progressbar" aria-label="覆盖更新进度" aria-valuemin="0" aria-valuemax="100"><i></i></div>'+
        '<div class="bp-road"><span>读取</span><span>合并</span><span>覆盖</span><span>刷新透视表</span><span>核查</span></div>'+
        '<div class="bp-stats"></div><div class="bp-wait"></div>';
      box.prepend(root)
    }
    const paused=job.state==='failed',finished=job.state==='done',phase=[0,1,2,2,2,3,4,5][p.index];
    root.classList.toggle('halted',paused);
    root.classList.toggle('complete',finished);
    root.querySelector('strong').textContent=paused?'更新暂停':finished?(job.reviewState==='issues'?'覆盖完成 · 有待核查项':'覆盖完成'):p.phase;
    root.querySelector('b').textContent=p.percent+'%';
    const track=root.querySelector('.bp-track');
    track.setAttribute('aria-valuenow',p.percent);
    track.firstElementChild.style.transform='scaleX('+(p.percent/100)+')';
    root.querySelectorAll('.bp-road span').forEach((node,i)=>{
      node.classList.toggle('is-current',i===phase);
      node.classList.toggle('is-past',i<phase)
    });
    const progress=[job.start+' 至 '+job.end,'已完成 '+(p.finishedSections??(p.done===p.total?p.sections:p.section-1))+' / '+p.sections+' 段','已处理 '+p.done+' / '+p.total+' 份报表'];
    if(p.errors)progress.push(p.errors+' 份异常');
    root.querySelector('.bp-stats').textContent=progress.join('　');
    const waits=(job.steps||[]).filter(([key,msg])=>/重试|排队|限流/.test(msg));
    root.querySelector('.bp-wait').textContent=p.index===0&&waits.length?waits.map(row=>row.join(' · ')).join('\n'):'';
    root.querySelector('.bp-wait').style.whiteSpace='pre-line';
  }

  function showTask(box,job,ongoing){
    if(job.state==='failed'){paused(box,job);meter(box,job);return}
    if(ongoing&&seenRun!==job.run&&!loading&&!stage&&!el('dc-more')?.open)Coverage.set(job.start,job.end);
    seenRun=job.run;
    if(!job.progress){
      box.innerHTML=note(job.msg)+(job.steps?.length?fold('分店进度',table('店铺与来源 状态',job.steps)):'' );
      return
    }
    if(box.dataset.job!==job.run||!box.querySelector('.batchProgress')){
      box.replaceChildren();box.dataset.job=job.run;
      meter(box,job);
      box.insertAdjacentHTML('beforeend','<div class="batchResult"></div>'+fold('分店进度','<div class="bp-shops"></div>'))
    }else meter(box,job);
    box.querySelector('.batchResult').textContent=job.state==='done'?job.msg:'';
    const shops=box.querySelector('.bp-shops');
    const rows=job.steps.filter(([k])=>k!=='覆盖进度');
    shops.closest('details').hidden=!rows.length;
    if(shops.dataset.last!==JSON.stringify(rows)){
      shops.dataset.last=JSON.stringify(rows);
      shops.innerHTML=table('店铺与来源 状态',rows)
    }
  }

  async function watch(initial=false){
  }
  function reset(e){
    Coverage.describe();
    if(e.target.name==='file'&&stage?.mode.includes('API'))return;
    if(e.target.name==='file')el('dc-last').hidden=true;
    else if(!el('dc-upload').querySelector('[name=file]').files.length)lastUpload()
    stage=null;el('dc-stage').replaceChildren();el('dc-status').textContent='';el('dc-read').textContent='读取并核对';el('adFetch').textContent='仅覆盖广告'
  }
  function upload(op,data,origin){
    data.set('op',op);data.set('csrf',csrf);
    const panel=origin.querySelector('#dc-file-progress'),bar=panel.querySelector('progress'),title=panel.querySelector('span');
    panel.hidden=false;bar.value=0;title.textContent='正在上传';
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open('POST','/api/report?path=/action');xhr.responseType='json';xhr.timeout=600000;
      xhr.upload.onprogress=e=>{
        if(e.lengthComputable){bar.value=Math.round(100*e.loaded/e.total);title.textContent='正在上传 '+bar.value+'%'}
      };
      xhr.upload.onload=()=>{bar.removeAttribute('value');title.textContent=op==='reread'?'正在重新解析报表…':'上传完成，正在解析报表…'};
      xhr.onerror=()=>reject(Error('上传连接中断，请重新读取'));
      xhr.ontimeout=()=>reject(Error('解析超时，请分批上传'));
      xhr.onload=()=>{
        const a=xhr.response;
        if(xhr.status===413)return reject(Error('本次上传超过 64 MB'));
        if(xhr.status!==200||!a?.stage)return reject(Object.assign(Error(a?.error||'未能读取报表，请检查登录状态'),{problems:a?.problems}));
        resolve(a)
      };
      xhr.send(data)
    }).finally(()=>{panel.hidden=true})
  }
  async function lastUpload(){
    const wrap=el('dc-last');
    if(!wrap)return;
    try{
      const res=await fetch('/update/last-upload',{cache:'no-store'});
      if(!res.ok||res.redirected)return;
      const saved=(await res.json()).upload;
      if(!wrap.isConnected||!saved||loading)return;
      wrap.hidden=false;
      wrap.querySelector('span').textContent=saved.name+(saved.count>1?' 等 '+saved.count+' 份':'');
      wrap.querySelector('button').onclick=()=>{
        const form=el('dc-upload');
        if(loading||posting)return;
        form.querySelector('[name=file]').value='';
        stage=null;
        read({target:form,preventDefault(){}},saved.ref)
      }
    }catch{}
  }
  async function read(e,ref=null){
    e.preventDefault();const origin=e.target;
    if(loading||posting)return;
    if(stage?.repair&&!confirm('更正报表将替换同类来源，财务仅替换对应店铺。请确认已选齐该范围的完整报表。'))return;
    loading=true;busyJob(apiBusy);el('dc-read').disabled=true;if(!stage?.repair)el('dc-stage').replaceChildren();
    el('dc-status').textContent='';
    const data=new FormData(origin);data.set('start',el('dc-start').value);data.set('end',el('dc-end').value);
    origin.querySelectorAll('input').forEach(input=>input.disabled=true);
    if(ref)data.set('ref',ref);
    const supplement=stage?.mode.includes('API')&&stage.cover===data.get('start')&&stage.end===data.get('end');
    if(supplement)data.set('token',stage.stage);
    try{const a=await upload(ref?'reread':supplement?'supplement':'inspect',data,origin);if(origin.isConnected&&el('dc-end').value===a.end)render(a)}
    catch(err){if(origin.isConnected){
      const target=el('dc-status');target.textContent=err.message;
      target.insertAdjacentHTML('beforeend',repairLinks(err.message)+problems(err.problems));
      el('dc-more').open=true
    }}
    finally{loading=false;origin.querySelectorAll('input,#dc-read').forEach(input=>input.disabled=false);busyJob(apiBusy)}
  }
  async function resume(id,btn){
    btn.disabled=true;
    const f=new FormData();f.set('id',id);
    try{const a=await act('resume',f);if(!btn.isConnected)return;if(page!==3)navigate(3);render(a)}
    catch(e){alert(e.message)}finally{btn.disabled=false}
  }
  function render(a){
    stage=a;planToken=null;el('dc-more').open=true;el('dc-last').hidden=true;
    el('dc-read').textContent=a.gaps?.length||a.mode.includes('API')?'补传并核对':'读取并核对';
    Coverage.set(a.cover,a.end);
    el('dc-status').textContent=a.mode+' · '+a.sources.length+' 份来源 · '+a.week+'　覆盖 '+a.cover+' 至 '+a.end;
    if((a.gaps||[]).some(row=>/排队|生成中|429/.test(row[2])))el('dc-status').textContent+=' · 有任务未完成，稍后点击「继续查询广告」';
    const pending=(a.gaps||[]).some(row=>/排队|生成中|429/.test(row[2]));
    el('adFetch').textContent='仅覆盖广告';
    const sources=a.sources,exists=j=>sources.some(s=>s.j===j&&s.valid&&s.covered!==0);
    const unavailable=j=>a.blocked.includes(j);
    const enabled=j=>exists(j)&&!unavailable(j);
    const options=(j,title,extra='')=>exists(j)?`<div class="dc-block">${check('dc-b'+j,title,unavailable(j))}${unavailable(j)?note('存在异常，已暂停该区域。'):extra}</div>`:'';
    const dates=sources.filter(s=>s.j===0&&s.valid).map(s=>s.period).flat().sort();
    let h=(a.repair?note('补传会替换同类来源，财务按店铺替换。未勾选的区域保留原值。'):'')+exceptions(a)+card('来源核对 · '+a.issue+' · '+a.week,
      (a.blocked.length?warn('以下区域暂停更新　'+a.blocked.map(label).join('、')+'。异常明细可在核对表查看。'):'')+
      (a.missing.length?note('未提供，保留历史　'+a.missing.join('、')):'')+stats(a)+
      
      fold('来源文件 · '+sources.length,sourceTable(a))+
      (a.warnings.length?fold('校验提示 · '+a.warnings.length,a.warnings.map(note).join(''),a.blocked.length>0):'')+adTable(a));
    const span=(prefix,start,end)=>`<div class="row dc-dates">${dateField(prefix+'-a','从',start)}${dateField(prefix+'-b','至',end)}</div>`;
    const scopes=options(0,'确认订单在所选期间完整',span('dc-orders',dates[0]>a.cover?dates[0]:a.cover,dates.at(-1)<a.end?dates.at(-1):a.end))+
      options(1,'确认库存为 '+a.week+' 的完整快照')+
      options(4,'确认各业务周推广累计数据完整')+
      options(5,'确认各自然月推广累计数据完整')+
      options(6,'确认按订单推广明细完整，按 BH 日期覆盖')+
      options(7,'确认退货明细完整，按 P 顾客发起时间覆盖并保留手工良品数量')+
      options(3,'按日期、SKU 和仓库核对仓储费',
        (a.baseline&&a.cover<='2026-12-01'&&a.end>='2026-12-06'?check('dc-past','一并核对已验证的 W49 十二月分仓历史'):'')+
        
        fold('指定完整日快照或确认更正',a.keys.map((k,i)=>`<div class="dc-key"><b>${esc(k)}</b><select id="dc-key${i}" aria-label="${esc(k)} 的处理方式"><option value="">部分来源，保留其他仓库</option><option value="correct">确认同仓更正</option><option value="whole">确认整日 SKU 快照</option></select></div>`).join('')));
    if(scopes)h+=card('确认更新范围',scopes);
    if(exists(2)){
      let shops='<option value="">待确认 · 仅暂存</option>'+a.shops.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');
      h+=card('财务来源与店铺',
        sources.map((s,i)=>{
          if(s.j!==2||!s.valid)return '';
          const id='dc-fin'+i,choice=s.fixed_shop?`<b class="dc-shop">${esc(s.shop)}</b>`:`<select id="${id}-shop" aria-label="财务来源 ${i+1} 店铺">${shops}</select>`;
          const from=s.period[0]<a.cover?a.cover:s.period[0],to=s.period[1]<a.end?s.period[1]:a.end;
          return `<div class="dc-fin"><div><b>${esc(s.fn)}</b><p>${s.valid} 行 · ${esc(s.period.join(' 至 '))} ${s.legacy?'· 旧版无 Q 列':''}</p></div><div class="row">${choice}${span(id,from,to)}${check(id,'确认期间完整',unavailable(2)||from>to)}</div></div>`
        }).join(''));
    }
    const usable=sources.some(s=>s.valid&&!unavailable(s.j));
    if(usable)h+=`<div class="dc-footer"><span role="status" id="dc-message">预览有效期 30 分钟</span><button class="primary" data-command="DataCenter.preview(this)">预览写入差异</button></div>`;
    else h+=note(pending?'广告数据尚未齐全，已保留历史。':'暂无可写入明细，可补传原始报表。');
    el('dc-stage').innerHTML=h;
    sources.filter(s=>s.api&&!unavailable(s.j)).forEach(s=>{const box=el('dc-b'+s.j);if(box)box.checked=true});
    if(a.repair)sources.forEach((s,i)=>{const box=el('dc-fin'+i);if(s.api&&s.j===2&&box&&!box.disabled)box.checked=true});
    if(el('dc-past'))el('dc-past').checked=false;
    sources.forEach((s,i)=>{const box=el('dc-fin'+i+'-shop');if(box&&s.shop)box.value=s.shop});
  }
  async function preview(btn){
    const checked=id=>Boolean(el(id)?.checked),val=id=>el(id)?.value;
    const span=id=>[val(id+'-a'),val(id+'-b')];
    const opts={blocks:[0,1,3,4,5,6,7].filter(j=>checked('dc-b'+j)),orders:span('dc-orders'),finance:{},whole:[],correct:[],baseline:checked('dc-past')};
    stage.sources.forEach((s,i)=>{
      if(s.j!==2||!s.valid)return;const id='dc-fin'+i;
      opts.finance[i]={shop:val(id+'-shop')??s.shop,complete:checked(id),range:span(id)}
    });
    stage.keys.forEach((k,i)=>{const type=val('dc-key'+i);if(type)opts[type].push(k)});
    const f=new FormData();if(el('dc-base')?.files[0])f.set('base',el('dc-base').files[0]);f.set('token',stage.stage);f.set('options',JSON.stringify(opts));
    const status=el('dc-message');
    if(stage.mode.includes('API')&&!opts.blocks.length&&!stage.sources.some(s=>s.j===2)){status.textContent='请选择要保存的报表';return}
    btn.disabled=true;status.textContent='正在生成原表副本并逐项重读，请稍候…';
    try{
      const data=await act('preview',f);if(!btn.isConnected)return;
      planToken=data.token;
      const a=data.audit;
      status.textContent='预览已生成，修改后请重新预览';
      const info=data.changed?'确认后仅写入下列范围，旧版本保留。':'没有管理明细变化，可单独保存本批核对和暂存记录。';
      show(`<div class="dc-preview">${heading('核对写入差异',a.week)}${note(info)}
        ${a.workbook?.length?'<h2>原工作簿覆盖预览</h2>'+table('区域 范围 旧行 新行 清空 新增',a.workbook)+'':''}
        ${a.details.length?table('区域 确认范围 旧行 新行 旧额 新额',a.details):''}
        ${a.totals?overview({issue:a.published,end:a.asof,next:a.next,totals:a.totals}).replace('已确认原表','待确认原表'):''}
        ${exceptions(a)}${auditContent(a)}
        <div class="dc-files"><h2>下载与复核</h2>
        <div class="row"><button data-command="DataCenter.download('audit',this)">下载核对表</button><button data-command="DataCenter.download('merged',this)">下载合并表</button></div>
        ${a.hasOriginal?`<p>Excel 汇总待重算。</p><button data-command="DataCenter.download('original',this)">下载原表预览</button>`:''}
        <p id="dc-download" role="status"></p></div>
        <div class="dc-footer"><button data-command="modal.close()">返回调整</button><button id="dc-confirm" class="primary" data-base="${data.base}" data-label="${data.changed?'确认覆盖并核查':'仅保存核对记录'}" data-command="DataCenter.save(this)"></button></div></div>`);
      syncWriteButton()
    }catch(e){
      status.textContent=e.message;
      if(/失效|版本已变/.test(e.message)){el('dc-more').open=true;lastUpload()}
      status.insertAdjacentHTML('beforeend',problems(e.problems)+repairLinks([e.message,...(e.problems||[])].join(' '))+'<button type="button" id="dc-correct">更正来源</button>');
      el('dc-correct').onclick=()=>{el('dc-more').open=true;el('dc-upload').querySelector('[name=file]').focus()}
    }finally{btn.disabled=false}
  }
  async function download(kind,btn,id){
    const f=new FormData();f.set('op','download');f.set('csrf',csrf);f.set('kind',kind);
    if(id)f.set('id',id);else f.set('token',planToken);
    const status=(kind==='current'&&el('export-status'))||el('dc-download')||el('dc-status');
    if(kind==='management'){
      const file=el('dc-template').files[0];
      if(!file){status.textContent='请先选择 W50 布局的管理表。';return}
      f.set('template',file)
    }
    const ledger=kind==='current'?X:null;
    btn.disabled=true;if(status)status.textContent=ledger?'正在导出全部店铺和已同步周期…':'正在生成并重读校验，请稍候…';
    try{
      const result=ledger
        ?await fetch('/ledger/export?'+new URLSearchParams({head:ledger.ver,revision:ledger.revision}))
        :await fetch('/action',{method:'POST',body:f});
      if(result.redirected)return location.reload();
      if(!result.ok)throw Error(result.status===413?'文件超过 64 MB':(await result.json()).error);
      const blob=ledger?await (await loadExcel()).ledgerWorkbook(await result.json(),ledger):await result.blob();
      if(signal.aborted)return;
      const link=document.createElement('a');link.href=URL.createObjectURL(blob);
      link.download=({original:'OZON_更新原表',current:'OZON_云端账本',management:'管理表副本_待重算',audit:'核对与暂存',merged:'合并总表'})[kind]+'_'+(ledger?'版本'+ledger.ver:id?'记录'+id:stage.cover+'_至_'+stage.end)+'.xlsx';
      const fileName=result.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/i);
      if(fileName)link.download=decodeURIComponent(fileName[1]);
      if(status){
        status.textContent=kind==='management'?'副本已重读。Excel 汇总仍需重算核验。':'文件已生成 ';
        link.textContent='下载 '+link.download;
        status.append(link)
      }
      link.click();
      window.setTimeout(()=>{URL.revokeObjectURL(link.href);link.remove()},120000);
    }catch(e){if(status)status.textContent=e.message;else alert(e.message)}finally{btn.disabled=false}
  }
  async function save(btn){
    if(apiBusy)return;
    if(Number(btn.dataset.base)<Number(btn.dataset.latest||0)){
      modal.close();return preview(el('dc-stage').querySelector('.dc-footer button'))
    }
    const f=new FormData();f.set('token',planToken);btn.disabled=true;btn.dataset.saving='1';
    try{btn.textContent='正在覆盖更新…';const result=await act('commit',f);modal.close();stage=null;
      // Release the tall upload subtree before the history view receives focus.
      main.replaceChildren();page=4;main.dataset.page='4';
      window.scrollTo({top:0,behavior:'instant'});el('cut').innerHTML='';
      await loadData();
      if(page===4){
        main.insertAdjacentHTML('afterbegin',note(result.msg));
        reportRoot.querySelector('#subtabs [aria-selected=true]')?.focus({preventScroll:true})
      }}
    catch(e){delete btn.dataset.saving;btn.disabled=false;btn.textContent='重试写入';alert(e.message)}
  }
  return {startJob,watch,reset,form,history,summary,read,resume,preview,save,download}
})();



const FeeSettings=(()=>{
 const link='<button type="button" class="feeJump" data-command="navigate(12)">设置计费映射 →</button>';
 let seq=0,saving=false;
 async function api(op,fields={}){
   const opts={cache:'no-store'};
   if(op){
     const f=new FormData();
     for(const [k,v] of Object.entries({op,csrf,...fields}))f.set(k,v);
     opts.method='POST';opts.body=f
   }
   const res=await fetch('/settings/fees',opts);
   if(res.redirected){location.reload();throw Error('请重新登录')}
   if(res.status===403)throw Error('仅管理员可设置计费类型');
   const data=await res.json();
   if(!res.ok)throw Error(data.error||'无法读取计费映射');
   return data
 }
 const showRow=(r,i)=>`<form class="termEdit" data-index="${i}">
   <div class="termInfo"><strong lang="ru">${esc(r.term)}</strong>
   <span>${esc(r.shop)} · ${esc(r.date)} · ${esc(fmt(r.amount))} RUB${r.line?' <span style="white-space:nowrap">· 第 '+esc(r.line)+' 行</span>':''}${r.count>1?' · 共 '+r.count+' 笔，显示首笔':''}</span></div>
   <label>中文计费名称<input name="cn" aria-label="中文计费名称" list="feeNames" maxlength="100" required placeholder="选择或输入名称" autocomplete="off"></label>
   <div><span>支出类别</span><select name="kind" id="termKind${i}" aria-label="支出类别"><option value="">请选择类别</option></select></div>
   <button class="primary" type="submit">同步到母版</button>
   <div class="termHint" role="status"></div>
 </form>`;
 function render(data,message,view){
   const pairs=Object.entries(data.mapping);
   const choices=[...new Set(pairs.map(x=>x[1][1]).filter(x=>x&&!['未匹配','未映射'].includes(x)))].sort((a,b)=>a.localeCompare(b,'zh'));
   const labels=[...new Set(pairs.map(x=>x[1][0]).filter(Boolean))];
   main.innerHTML=`<section class="box feeConfig">
     <div class="feeHeading"><h2>计费类型映射</h2><button type="button" id="feeScan">刷新待匹配词条</button></div>
     <p role="status" id="feeMessage"></p>
     <div class="feeHeading"><strong>待匹配 · ${data.pending.length}</strong>
     ${data.failed?'<button id="feeBatch" class="feeJump">返回数据导入 · '+esc(data.failed.join(' 至 '))+' →</button>':''}</div>
     <datalist id="feeNames">${labels.map(v=>'<option value="'+esc(v)+'"></option>').join('')}</datalist>
     ${data.pending.map(showRow).join('')||'<div class="termEmpty">'+(data.scan?'可从上次失败的批次读取词条':'暂无待匹配词条')+'</div>'}
   </section>
   <section class="box feeConfig">
     <div class="feeHeading"><h2>母版词条 · ${pairs.length}</h2><button id="feeMode" type="button" aria-pressed="false">进入编辑模式</button><input id="feeSearch" type="search" aria-label="查询母版词条" placeholder="搜索原文、中文或类别"></div>
     <div id="termList"></div>
   </section>`;
   const notice=el('feeMessage');
   notice.textContent=message||data.notice||'';
   const search=el('feeSearch');
   const mode=el('feeMode');
   let editing=!!view?.editing;
   search.value=view?.q||'';
   const state=()=>({editing,q:search.value});
   mode.onclick=()=>{editing=!editing;filter()};
   function editTerm(term,[original,category]){
     if(saving)return;
     show('<form class="feeModify"><h2>编辑计费类型</h2><strong lang="ru">'+esc(term)+'</strong>'+
       '<label>中文计费名称<input name="cn" required maxlength="100" autocomplete="off" list="feeNames"></label>'+
       '<label>支出类别<select name="kind" required></select></label>'+
       '<div role="status"></div><footer><button type="button">取消</button><button type="submit" class="primary" disabled>保存并同步</button></footer></form>');
     const form=inside.querySelector('.feeModify'),{cn,kind}=form.elements;
     cn.value=original;
     for(const value of choices)kind.add(new Option(value,value));
     kind.value=category;
     const save=form.querySelector('[type=submit]'),hint=form.querySelector('[role=status]');
     form.querySelector('[type=button]').onclick=()=>modal.close();
     form.oninput=form.onchange=()=>{save.disabled=saving||!cn.value.trim()||!kind.value||(cn.value.trim()===original&&kind.value===category)};
     cn.focus();
     form.onsubmit=async event=>{
       event.preventDefault();
       if(saving||save.disabled)return;
       const fields={term,cn:cn.value.trim(),kind:kind.value,ver:data.ver};
       if(!confirm(term+'\n'+original+' / '+category+' → '+fields.cn+' / '+fields.kind+'\n确认同步到母版和网页？'))return;
       const drafts=readDrafts(),scan=el('feeScan');
       saving=cn.disabled=kind.disabled=save.disabled=scan.disabled=mode.disabled=true;
       notice.textContent=hint.textContent='正在写入并核对母版…';
       try{
         const saved=await api('edit',fields);
         if(form.isConnected)modal.close();
         await loadData(true);
         if(page===12)await open(null,'已更新母版 #'+saved.ver+' · '+term,drafts,state());
       }catch(e){
         notice.textContent=hint.textContent=e.message;
         cn.disabled=kind.disabled=save.disabled=scan.disabled=mode.disabled=false
       }finally{saving=false}
     }
   }
   function filter(){
     mode.textContent=editing?'退出编辑模式':'进入编辑模式';
     mode.setAttribute('aria-pressed',String(editing));
     const q=search.value.trim().toLowerCase();
     const rows=pairs.filter(([k,v])=>[k,...v].some(x=>String(x).toLowerCase().includes(q)));
     const list=el('termList');
     list.innerHTML=table('计费原文 中文计费名称 支出类别',rows.map(([k,v])=>[k,...v]));
     if(!editing)return;
     const head=document.createElement('th');head.textContent='操作';list.querySelector('thead tr').append(head);
     list.querySelectorAll('tbody tr').forEach((row,i)=>{
       const [term,pair]=rows[i],cell=row.insertCell();
       if(!pair[0]||!choices.includes(pair[1])||['未匹配','未映射'].includes(pair[0])){cell.textContent='待匹配';return}
       const btn=document.createElement('button');
       btn.type='button';btn.textContent='编辑';btn.title=term;
       btn.onclick=()=>editTerm(term,pair);cell.append(btn)
     })
   }
   search.oninput=filter;filter();
   const forms=Array.from(main.querySelectorAll('.termEdit'));
   const readDrafts=()=>forms.map(f=>[data.pending[+f.dataset.index].term,f.elements.cn.value,f.elements.kind.value]);
   el('feeScan').onclick=()=>open('scan','',readDrafts(),state());
   if(data.failed)el('feeBatch').onclick=()=>{
     navigate(3);
     Coverage.set(...data.failed)
   };
   for(const form of main.querySelectorAll('.termEdit')){
     const r=data.pending[+form.dataset.index],kind=form.elements.kind,cn=form.elements.cn;
     const hint=form.querySelector('.termHint');
     for(const value of choices)kind.add(new Option(value,value));
     const old=data.mapping[r.term];
     if(old&&labels.includes(old[0])&&!['未匹配','未映射'].includes(old[0]))cn.value=old[0];
     if(old&&choices.includes(old[1]))kind.value=old[1];
     form.onsubmit=async event=>{
       event.preventDefault();if(saving)return;
       if(!cn.value.trim()||!kind.value){hint.textContent='请填写中文名称并选择支出类别';return}
       const fields={term:r.term,cn:cn.value.trim(),kind:kind.value,ver:data.ver};
       if(!confirm(fields.term+' → '+fields.cn+' / '+fields.kind+'\n确认同步到母版和网页？'))return;
       saving=true;
       const button=form.querySelector('button[type=submit]');
       button.disabled=kind.disabled=cn.disabled=el('feeScan').disabled=true;
       hint.textContent='正在写入并核对母版…';
       try{
         const saved=await api('apply',fields);
         const text='已同步至母版 #'+saved.ver+' · '+fields.term+' → '+fields.cn+' / '+fields.kind;
         const drafts=readDrafts();
         await loadData(true);
         if(page===12){frame();await open(null,text,drafts,state())}
       }catch(err){
         hint.textContent=err.message;
         button.disabled=kind.disabled=cn.disabled=false;
         if(el('feeScan'))el('feeScan').disabled=false
       }finally{saving=false}
     }
   }
 }
 async function open(op=null,message='',drafts=[],view=null){
   const id=++seq;
   main.innerHTML=card('计费类型映射','<p role="status">正在读取词条…</p>');
   try{
     let data=await api(op);
     if(id!==seq||page!==12)return;
     if(!op&&data.scan&&!message)data=await api('scan');
     if(id!==seq||page!==12)return;
     render(data,message,view);
     for(const f of main.querySelectorAll('.termEdit')){
       const draft=drafts.find(d=>d[0]===data.pending[+f.dataset.index].term);
       if(draft){
         f.elements.cn.value=draft[1];f.elements.kind.value=draft[2];
         f.elements.kind.dispatchEvent(new Event('change',{bubbles:true}))
       }
     }
   }catch(e){if(id===seq&&page===12)main.innerHTML=card('计费类型映射',warn(e.message)+'<button data-command="FeeSettings.open()">重试</button>')}
 }
 return {open,link}
})();

 const actions={editStore,removeStore,undo,navigate,'modal.close':()=>modal.close(),
  'FeeSettings.open':FeeSettings.open,'Coverage.preset':Coverage.preset,'Coverage.review':Coverage.review,'Coverage.restore':Coverage.restore,
  'DataCenter.preview':DataCenter.preview,'DataCenter.download':DataCenter.download,'DataCenter.save':DataCenter.save,
  'DataCenter.startJob':DataCenter.startJob,'DataCenter.resume':DataCenter.resume,reload:()=>loadData()};
 reportRoot.addEventListener('click',async event=>{
  const button=event.target.closest('button[data-command]');
  if(!button||button.disabled)return;
  const match=/^([a-zA-Z.]+)\((.*)\)$/.exec(button.dataset.command);
  if(!match||!Object.hasOwn(actions,match[1]))return;
  const args=[];
  for(const arg of match[2]?match[2].split(','):[]){
   if(arg==='this')args.push(button);
   else if(arg==='true'||arg==='false')args.push(arg==='true');
   else if(/^-?\d+$/.test(arg))args.push(Number(arg));
   else if(/^'[a-z]+'$/.test(arg))args.push(arg.slice(1,-1));
   else return
  }
  try{await actions[match[1]](...args)}catch(e){if(!signal.aborted)alert(e.message)}
 });
 reportRoot.addEventListener('submit',e=>{if(e.target.id==='dc-upload'){e.preventDefault();DataCenter.read(e)}});
 reportRoot.addEventListener('change',e=>{
  if(e.target.closest('#dc-upload'))DataCenter.reset(e);
  else if(e.target===scope)draw();
  else if(e.target.closest('#adminFilters'))loadData()
 });
 tabs.innerHTML=['对账','数据导入','历史批次'].map((t,i)=>'<button role="tab" type="button">'+t+'</button>').join('');
 tabs.onclick=e=>{const b=e.target.closest('button');if(b&&X)navigate(2+[...tabs.children].indexOf(b))};
 tabs.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)||!X)return;
  e.preventDefault();
  const index=e.key==='Home'?0:e.key==='End'?2:(page-2+(e.key==='ArrowRight'?1:2))%3;
  navigate(index+2);tabs.children[index].focus()
 };
 if(initial===7){frame();storesPage();return}
 if(initial===2&&upload)page=3;
 main.textContent='正在读取…';
 loadData().then(()=>{
   if(!X||signal.aborted)return;
   if(page!==3&&center())DataCenter.watch(true);
   if(page===3&&upload){
    for(const k of ['start','end']){
      const input=el('dc-'+k);
      if(input&&upload[k]){input.value=k==='end'&&upload[k]>X.publication.today?X.publication.today:upload[k];input.dispatchEvent(new Event('change',{bubbles:true}))}
    }
    el('adFetch')?.focus()
   }
 })
}

function demo(){page=0;main.innerHTML="<div class=\"samplebar\"><b>\u793a\u4f8b\u6570\u636e</b><div class=\"seg\"><button aria-pressed=\"true\" data-unit=\"week\">\u6309\u5468</button><button aria-pressed=\"false\" data-unit=\"month\">\u6309\u6708</button></div><a href=\"/#sales\" >\u767b\u5f55\u5de5\u4f5c\u53f0 \u2197</a></div>\n<div id=\"compare\"><div id=\"modules\"></div></div>";function show(unit){
 const weekly=unit==='week',factor=weekly?1:4;
 const ps=[184200,216400,196800,258600].map((v,i)=>{
 const sales=v*factor,rev=sales-[11000,14000,7500,16900][i]*factor,profit=[28600,40300,25400,53900][i]*factor,net=rev-profit;
 const start=weekly?['2026-11-30','2026-12-07','2026-12-14','2026-12-21'][i]:['2026-09-01','2026-10-01','2026-11-01','2026-12-01'][i];
 const coverage=weekly?['2026-12-06','2026-12-13','2026-12-20','2026-12-27'][i]:['2026-09-30','2026-10-31','2026-11-30','2026-12-31'][i];
 const a=Math.round(sales*[.46,.52,.39,.48][i]),b=Math.round(sales*.31);
 X.bizCalendar[start]='W120'+(i+1);
 return {start,coverage,quoteThrough:coverage,quoteMean:[12.14,12.31,12.28,12.36][i],sales,rev,profit,margin:profit/rev,orders:[125,148,135,172][i]*factor,units:[138,159,147,186][i]*factor,mix:{'店铺 A':a,'店铺 B':b,'店铺 C':sales-a-b},expenses:{net,positive:net,credit:0,lines:[['采购成本',net*.54],['平台佣金',net*.21],['尾程物流',net*.14],['推广费',net*.08],['其他',net*.03]]}}
 });
 Compare.sample(ps,unit);
 reportRoot.querySelectorAll('[data-unit]').forEach(b=>{b.setAttribute('aria-pressed',b.dataset.unit===unit);b.onclick=()=>show(b.dataset.unit)})
}
show('week');
}
 return {update(next,monitor,choice,context){
   X=context;
   csrf=X.csrf;
   exclude.value=X.issue?'1':'0';
   if(next===-1){demo();return}
   if([2,7,12].includes(next)){if(page===next)return;page=next;mountManagement(next,navigate,registry,loadData,signal,upload);return}
   const {shop,...values}=choice;
   if(next!==page){main.replaceChildren();page=next}
   scope.value=shop;Compare.setScope(values);Compare.setMonitor(monitor,false);
   if(page===11)Compare.ratesPage();else Compare.mount()
 }};
};
