'use client';
import {PanelSkeleton} from './table-skeleton';
import {useClock} from './use-clock';
import {IssueFold} from "./issue-fold";
import {SyncButton} from './sync-button';
import {FilterMultiSelect} from './filter-select';
import {useEffect,useRef,useState} from 'react';
import {ShieldCheck,UserPlus,Mail,KeyRound,History,RefreshCw} from 'lucide-react';
import {LiquidButton} from './liquid-controls';
import {FeeDialog} from './price-fees';
import type {PermissionBook,PermissionStore,PriceGrant} from '../lib/account-permissions';
import type {PermissionGovernance,PermissionTransfer,ManagementRole} from '../lib/permission-governance';
type View={me:{email:string;isOwner:boolean;canWrite:boolean;stores:{id:string;name:string}[];managementRole:ManagementRole;canManage:boolean};book?:PermissionBook;stores?:PermissionStore[];governance?:PermissionGovernance;invitation?:PermissionTransfer&{revision:number}};
type TransferEdit={mode:'start-transfer'|'cancel-transfer'|'accept-transfer';email:string;review:boolean;revision:number;transferId?:string};
const governanceLabels={bootstrap:'初始化模块管理权','start-transfer':'发起所有权移交','cancel-transfer':'撤销移交邀请','accept-transfer':'完成所有权移交','bind-admin':'管理员完成身份绑定'};
type Edit={mode:'grant'|'update'|'revoke';grant?:PriceGrant;email:string;storeIds:string[]};
const time=(s:string)=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const actionLabels={grant:'授予改价权限',update:'修改店铺范围',revoke:'撤销改价权限',bind:'账号完成登录绑定'};
export function AccountPermissionsPanel(){
  const [view,setView]=useState<View|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [edit,setEdit]=useState<Edit|null>(null),[busy,setBusy]=useState(false),[formError,setFormError]=useState(''),[auditPage,setAuditPage]=useState(0);
  const [transferEdit,setTransferEdit]=useState<TransferEdit|null>(null);
  const saving=useRef(false);
  const now=useClock(!!view?.invitation);
  async function read(signal?:AbortSignal){
    const r=await fetch('/api/account-permissions',{cache:'no-store',signal}),v=await r.json() as View&{error?:string};
    if(!r.ok)throw new Error(v.error||'读取账号权限失败');
    return v;
  }
  async function load(){const value=await read();setView(value);return value;}
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    read(signal).then(value=>{if(!signal.aborted)setView(value)}).catch(e=>{if(!signal.aborted)setError(e.message)}).finally(()=>{if(!signal.aborted)setLoading(false)});
    return ()=>controller.abort();
  },[]);
  async function refresh(){setLoading(true);setError('');try{await load();}catch(e){setError((e as Error).message);}finally{setLoading(false);}}
  function open(next:Edit){setEdit(next);setFormError('');setMessage('');}
  async function save(){
    if(saving.current||!edit||!view?.book)return;
    saving.current=true;setBusy(true);setFormError('');
    try{
      const r=await fetch('/api/account-permissions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        action:edit.mode,email:edit.email,grantId:edit.grant?.id,storeIds:edit.storeIds,revision:view.book.revision,
      })}),v=await r.json() as View&{error?:string;code?:string};
      if(!r.ok){if(v.code==='PERMISSION_CONFLICT')await load();throw new Error(v.error||'保存授权失败');}
      setView(v);setMessage(edit.mode==='revoke'?'已撤销 '+edit.email+' 的改价权限':'已保存 '+edit.email+' 的改价权限');setEdit(null);setAuditPage(0);
      window.dispatchEvent(new Event('kroom:permissions-changed'));
    }catch(e){setFormError((e as Error).message);}finally{saving.current=false;setBusy(false);}
  }
  function openTransfer(mode:TransferEdit['mode']){
    const revision=mode==='accept-transfer'?view?.invitation?.revision:view?.governance?.revision;
    if(revision===undefined)return;
    const transferId=mode==='accept-transfer'?view?.invitation?.id:view?.governance?.pendingTransfer?.id;
    setTransferEdit({mode,email:mode==='accept-transfer'?view?.me.email||'':view?.governance?.pendingTransfer?.toEmail||'',review:mode!=='start-transfer',revision,transferId});setFormError('');setMessage('');
  }
  async function transfer(){
    if(saving.current||!transferEdit||!view)return;
    saving.current=true;setBusy(true);setFormError('');
    try{
      const r=await fetch('/api/account-permissions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        action:transferEdit.mode,email:transferEdit.email,transferId:transferEdit.transferId,revision:transferEdit.revision,confirmed:true,
      })}),v=await r.json() as View&{error?:string;code?:string};
      if(!r.ok){if(v.code==='PERMISSION_CONFLICT')await load();throw new Error(v.error||'移交操作失败');}
      setView(v);setMessage(transferEdit.mode==='start-transfer'?'移交邀请已登记。请接收方使用该邮箱登录本网站，在「网站设置 → 改价授权」明确接受；系统未发送邮件。接收前你的权限保持不变。':transferEdit.mode==='cancel-transfer'?'移交邀请已撤销，管理权限保持不变。':'改价授权管理权已交接，原所有人已保留为管理员。');setTransferEdit(null);
      window.dispatchEvent(new Event('kroom:permissions-changed'));
    }catch(e){setFormError((e as Error).message);}finally{saving.current=false;setBusy(false);}
  }
  const enabled=view?.stores?.filter(s=>s.enabled)||[],grants=view?.book?.grants||[],active=grants.filter(g=>g.active),events=view?.book?.events||[];
  return <div className="account-permissions">
    <div className="account-module-heading"><h2>改价授权</h2></div>
    <section className="panel account-identity">
      <div className="account-icon"><ShieldCheck size={25}/></div>
      <div className="account-identity-copy">
        {view?<>
          <span className="account-eyebrow">当前登录账号</span><h2>{view.me.email}</h2>
          <p>{view.me.managementRole==='owner'?'改价授权所有人':view.me.managementRole==='admin'?'工作台管理员':'普通账号'}</p>
          <p>{view.me.canWrite?'已授权店铺（未连接线上改价）：'+view.me.stores.map(s=>s.name).join('、'):'暂无实际改价权限'}</p>
        </>:loading?<PanelSkeleton lines={2} label="正在读取账号"/>:<h2>当前登录账号</h2>}
      </div>
      <SyncButton className="button" running={loading} success={!error&&!!view} disabled={loading||busy} busyLabel="刷新中" onClick={refresh}><RefreshCw size={16}/>刷新权限</SyncButton>
    </section>
    {error&&<IssueFold label="异常"><p className="notice error" role="alert">{error}</p></IssueFold>}
    {message&&<p className="notice neutral" role="status">{message}</p>}
    {view?.invitation&&<section className="panel account-transfer-invitation"><h2>待你接受的管理权移交</h2>
      <p>{view.invitation.fromEmail} 邀请 <strong>{view.invitation.toEmail}</strong> 成为「改价授权」所有人。</p>
      <p>仅移交本模块管理权；不会自动扩大实际改价的店铺范围。接受后，原所有人保留为管理员。</p>
      <p>有效期至 {time(view.invitation.expiresAt)}</p>
      <LiquidButton className="button primary" disabled={busy||loading||now>=Date.parse(view.invitation.expiresAt)} onClick={()=>openTransfer('accept-transfer')}>查看并接受移交</LiquidButton>
      {now>=Date.parse(view.invitation.expiresAt)&&<p className="notice error">邀请已过期，请联系当前所有人重新发起。</p>}
    </section>}
    {view?.me.canManage?<>
      {view.governance&&<section className="panel account-governance"><div className="panel-head"><div><h2>模块管理权</h2></div>
        {view.me.managementRole==='owner'&&<LiquidButton className="button" disabled={busy||loading||!!view.governance.pendingTransfer} onClick={()=>openTransfer('start-transfer')}>移交管理权</LiquidButton>}
      </div><div className="account-owner"><ShieldCheck size={18}/><div><strong>改价授权所有人</strong><span>{view.governance.owner.email}</span></div><span className="account-pill">所有人</span></div>
      <div className="account-admins"><h3>管理员</h3>{view.governance.admins.length?view.governance.admins.map(a=><div key={a.subjectId||a.email}><span>{a.email}</span><span className="account-pill">{a.subjectId?'管理员':'管理员 · 待登录绑定'}</span></div>):<p>暂无其他管理员</p>}</div>
      {view.governance.pendingTransfer&&<div className="notice neutral"><strong>等待 {view.governance.pendingTransfer.toEmail} 接受移交</strong><p>请通知接收方用此邮箱登录，在本页接受移交。接受前由原所有人管理。</p><p>有效期至 {time(view.governance.pendingTransfer.expiresAt)}</p>
        {view.me.managementRole==='owner'&&<LiquidButton className="button" disabled={busy} onClick={()=>openTransfer('cancel-transfer')}>撤销移交邀请</LiquidButton>}
      </div>}
      <details className="operation-details"><summary>管理角色说明</summary><p>所有人可移交本模块。所有人和管理员可为成员分配店铺改价权限。</p></details>
      </section>}
      <div className="account-metrics">
        <div className="panel"><span>已授权账号</span><strong>{active.length}</strong><small>具有商品改价权限</small></div>
        <div className="panel"><span>待登录绑定</span><strong>{active.filter(g=>!g.subjectId).length}</strong><small>使用被授权邮箱登录后生效</small></div>
        <div className="panel"><span>可授权店铺</span><strong>{enabled.length}</strong><small>仅选择当前已启用店铺</small></div>
      </div>
      <section className="panel account-list-panel">
        <div className="panel-head"><div><h2>账号授权</h2></div>
          <LiquidButton className="button primary" disabled={loading||!enabled.length} onClick={()=>open({mode:'grant',email:'',storeIds:[]})}><UserPlus size={17}/>授权账号</LiquidButton></div>
        <p className="account-hint">填写登录邮箱。新增店铺需单独授权。</p>
        <div className="table-scroll"><table className="account-table"><thead><tr><th>账号邮箱</th><th>状态</th><th>允许改价的店铺</th><th className="num">最近变更</th><th>管理</th></tr></thead><tbody>
          {grants.map(g=><tr key={g.id}><td><strong>{g.email}</strong><small>{g.subjectId?'已绑定登录账号':'尚未登录绑定'}</small></td>
            <td><span className={'account-pill '+(g.active?'enabled':'revoked')}>{g.active?'已授权':'已撤销'}</span></td>
            <td><div className="account-scope">{g.stores.map(s=>{
              const current=view.stores?.find(v=>v.id===s.id&&v.clientId===s.clientId&&v.enabled);
              return <span key={s.id} className={current?'':'unavailable'}>{current?.name||s.name}{current?'':' · 已停用或变更'}</span>;
            })}</div></td>
            <td className="num">{time(g.updatedAt)}<small>{g.updatedBy}</small></td>
            <td><div className="account-row-actions"><button className="text-button" onClick={()=>open({mode:'update',grant:g,email:g.email,storeIds:g.stores.filter(s=>enabled.some(v=>v.id===s.id&&v.clientId===s.clientId)).map(s=>s.id)})}>{g.active?'修改店铺范围':'重新授权'}</button>
              {g.active&&<button className="text-button account-revoke" onClick={()=>open({mode:'revoke',grant:g,email:g.email,storeIds:g.stores.map(s=>s.id)})}>撤销权限</button>}</div></td>
          </tr>)}
        </tbody></table></div>
        {!grants.length&&<div className="account-empty"><KeyRound size={30}/><h3>还没有授权其他账号</h3></div>}
      </section>
      <section className="panel account-audit">
        <div className="panel-head"><div><h2><History size={19}/>授权变更记录</h2><p>保留最近 100 条记录 · 北京时间</p></div></div>
        {events.length?<><div className="table-scroll"><table><thead><tr><th className="num">时间</th><th>操作人</th><th>操作</th><th>目标账号</th><th>店铺范围</th></tr></thead><tbody>
          {events.slice(auditPage*10,auditPage*10+10).map(e=><tr key={e.id}><td className="num">{time(e.at)}</td><td>{e.actor}</td><td>{actionLabels[e.action]}</td><td>{e.email}</td><td>{e.stores.join('、')}</td></tr>)}
        </tbody></table></div><div className="table-foot"><span>{events.length} 条记录</span><div><button disabled={!auditPage} onClick={()=>setAuditPage(p=>p-1)}>上一页</button><span>{auditPage+1} / {Math.ceil(events.length/10)}</span><button disabled={(auditPage+1)*10>=events.length} onClick={()=>setAuditPage(p=>p+1)}>下一页</button></div></div></>:<p className="account-hint">暂无授权变更记录。</p>}
      </section>
      {view.governance&&<section className="panel account-audit"><div className="panel-head"><div><h2><History size={19}/>管理权交接记录</h2><p>保留最近 100 条记录 · 北京时间</p></div></div><div className="table-scroll"><table><thead><tr><th className="num">时间</th><th>操作人</th><th>操作</th><th>目标账号</th></tr></thead><tbody>{view.governance.events.map(e=><tr key={e.id}><td className="num">{time(e.at)}</td><td>{e.actor}</td><td>{governanceLabels[e.action]}</td><td>{e.target}</td></tr>)}</tbody></table></div></section>}
    </>:view&&<section className="panel account-help"><Mail size={24}/><h2>由模块管理人员分配改价权限</h2><p>请将上方账号邮箱提供给改价授权所有人或管理员。完成授权后点击「刷新权限」，然后前往价格监控操作。</p>
      <p>已有改价结果仍可查看；撤销权限后不能发起新的改价。</p></section>}
    {transferEdit&&<FeeDialog title={transferEdit.mode==='start-transfer'?'移交改价授权管理权':transferEdit.mode==='accept-transfer'?'接受改价授权管理权':'撤销移交邀请'} locked={busy} onClose={()=>setTransferEdit(null)}>
      <div className="account-transfer-dialog">
      {transferEdit.mode==='start-transfer'&&!transferEdit.review?<form onSubmit={e=>{e.preventDefault();setFormError('');setTransferEdit({...transferEdit,email:transferEdit.email.trim().toLowerCase(),review:true});}}><label>接收账号邮箱<input type="email" required autoComplete="off" maxLength={254} value={transferEdit.email} placeholder="填写接收方登录本站的邮箱" onChange={e=>setTransferEdit({...transferEdit,email:e.target.value})}/></label><p>下一步将再次展示接收账号供你核对。</p><div className="modal-actions"><LiquidButton type="button" className="button" onClick={()=>setTransferEdit(null)}>取消</LiquidButton><LiquidButton type="submit" className="button primary">核对接收账号</LiquidButton></div></form>:<>
        <p>{transferEdit.mode==='start-transfer'?'接收账号':transferEdit.mode==='accept-transfer'?'当前登录的接收账号':'撤销接收账号'}：<strong>{transferEdit.email}</strong></p>
        <p>仅涉及「改价授权」管理权；整个网站、店铺、Ozon 账号及现有实际改价权限保持不变。</p>
        <p>{transferEdit.mode==='start-transfer'?'对方须登录并明确接受。交接完成时你将保留为管理员；在此之前你的权限保持不变。':transferEdit.mode==='accept-transfer'?'确认后你将成为本模块所有人，原所有人保留为管理员，其他管理员保持不变。':'撤销后此邀请不能再被接受，现有权限保持不变。'}</p>
        {formError&&<p className="notice error" role="alert">{formError}</p>}
        <div className="modal-actions"><LiquidButton className="button" disabled={busy} onClick={()=>setTransferEdit(null)}>取消</LiquidButton>{transferEdit.mode==='start-transfer'&&<LiquidButton className="button" disabled={busy} onClick={()=>setTransferEdit({...transferEdit,review:false})}>修改邮箱</LiquidButton>}<LiquidButton className="button primary" disabled={busy} onClick={()=>void transfer()}>{busy?'正在处理…':transferEdit.mode==='start-transfer'?'确认发起移交':transferEdit.mode==='accept-transfer'?'确认接受并交接':'确认撤销邀请'}</LiquidButton></div>
      </>}
      </div>
    </FeeDialog>}
    {edit&&<FeeDialog title={edit.mode==='revoke'?'撤销改价权限':edit.mode==='grant'?'授权账号':edit.grant?.active?'修改店铺范围':'重新授权账号'} locked={busy} onClose={()=>setEdit(null)}>
      <form className="account-grant-form" onSubmit={e=>{e.preventDefault();void save();}}>
        <label>账号邮箱<input type="email" required autoComplete="off" maxLength={254} readOnly={edit.mode!=='grant'} value={edit.email} placeholder="填写对方登录工作台的邮箱" onChange={e=>setEdit({...edit,email:e.target.value})}/></label>
        {edit.mode==='revoke'?<p className="notice error">将撤销该账号的全部改价授权。新的改价提交会被阻止；已发送到 Ozon 的请求无法撤回。</p>:<>
          <div className="account-grant-header"><h3>允许改价的店铺</h3><label><input type="checkbox" checked={!!enabled.length&&enabled.every(s=>edit.storeIds.includes(s.id))} onChange={e=>setEdit({...edit,storeIds:e.target.checked?enabled.map(s=>s.id):[]})}/>全选当前启用店铺</label></div>
          <FilterMultiSelect label="允许改价的店铺" disabled={busy||enabled.length===0} options={enabled.map(s=>({value:s.id,label:s.name}))}
            value={edit.storeIds} onValueChange={storeIds=>setEdit({...edit,storeIds})}/>
          <p className="account-hint">已选 {edit.storeIds.length} 家店铺。该账号可以预览、确认改价及重试失败项；价格计算和逐次确认规则相同。</p>
        </>}
        {formError&&<p className="notice error" role="alert">{formError}</p>}
        <div className="modal-actions"><LiquidButton type="button" className="button" disabled={busy} onClick={()=>setEdit(null)}>取消</LiquidButton>
          <LiquidButton type="submit" className={'button '+(edit.mode==='revoke'?'account-danger':'primary')} disabled={busy||(edit.mode!=='revoke'&&!edit.storeIds.length)}>{busy?'正在保存…':edit.mode==='revoke'?'确认撤销':edit.mode==='grant'?'授予改价权限':'保存授权'}</LiquidButton></div>
      </form>
    </FeeDialog>}
  </div>;
}
