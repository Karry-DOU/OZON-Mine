'use client';
import {useRef,useState} from 'react';
import {FeeDialog} from './price-fees';
import {LiquidButton} from './liquid-controls';
import {manufacturerChanges,settingAmount,type ManufacturerChange} from '../lib/price-editing';

type Line={offer:string;amount:number|null};
type Props={store:string;lines:Line[];onSave:(records:ManufacturerChange[])=>Promise<void>;onClose:()=>void};
export function ManufacturerPriceEditor({store,lines,onSave,onClose}:Props){
  const [drafts,setDrafts]=useState(()=>lines.map(line=>line.amount===null?'':String(line.amount)));
  const [common,setCommon]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const writing=useRef(false);
  let changes:ManufacturerChange[]=[],invalid='';
  try{changes=manufacturerChanges(lines,drafts);}catch(e){invalid=(e as Error).message;}
  function fill(){
    try{const amount=settingAmount(common,'统一厂家控价');if(amount===null)throw new Error('请先填写统一金额');
      setDrafts(lines.map(()=>String(amount)));setCommon('');setError('');
    }catch(e){setError((e as Error).message);}
  }
  async function save(){
    if(writing.current||invalid||!changes.length)return;
    writing.current=true;setBusy(true);setError('');
    try{await onSave(changes);onClose();}catch(e){setError((e as Error).message);}
    finally{writing.current=false;setBusy(false);}
  }
  return <FeeDialog title={store+' · 厂家控价设置'} locked={busy} onClose={onClose}>
    <p className="fee-caption">已选 {lines.length} 个货号 · 单位 ₽。厂家控价仅供参考，留空保存将清除该值。</p>
    <fieldset className="cost-fields manufacturer-fields" disabled={busy}>
      {lines.length>1&&<div className="cost-fill">
        <label>统一厂家控价（₽）<input aria-label="统一厂家控价" inputMode="decimal" value={common} placeholder="输入统一金额" onChange={e=>setCommon(e.target.value)}/></label>
        <LiquidButton className="button" disabled={!common.trim()} onClick={fill}>应用到 {lines.length} 行</LiquidButton>
        <LiquidButton className="button" onClick={()=>{setDrafts(lines.map(()=>''));setCommon('');setError('');}}>清除所选控价</LiquidButton>
      </div>}
      <div className="table-scroll cost-grid manufacturer-grid"><table className="fee-detail"><thead><tr><th>货号</th><th className="num">当前控价</th><th className="num">厂家控价（₽）</th></tr></thead>
        <tbody>{lines.map((line,i)=><tr key={line.offer}><th>{line.offer}</th><td className="num">{line.amount===null?'未设置':line.amount.toLocaleString('zh-CN')+' ₽'}</td>
          <td className="num"><input aria-label={line.offer+' 厂家控价'} inputMode="decimal" value={drafts[i]} placeholder="未设置"
            onChange={e=>{const value=e.target.value;setDrafts(prev=>prev.map((d,j)=>i===j?value:d));setError('');}}/></td></tr>)}</tbody>
      </table></div>
    </fieldset>
    {(invalid||error)&&<p className="notice error" role="alert">{invalid||error}</p>}
    <div className="modal-actions"><LiquidButton className="button" disabled={busy} onClick={onClose}>取消</LiquidButton>
      <LiquidButton className="button primary" disabled={busy||!!invalid||!changes.length||!!common.trim()} onClick={save}>{busy?'正在保存…':'保存 '+changes.length+' 个货号'}</LiquidButton>
    </div>
  </FeeDialog>;
}
