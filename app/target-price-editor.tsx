'use client';
import {useId,useRef,useState} from 'react';
import {manufacturerLabel,type ManufacturerPrice} from '../lib/price-editing';

type Props={offer:string;currency:string;value:string;dirty:boolean;error?:string;disabled:boolean;manufacturer?:ManufacturerPrice;
  onChange:(value:string)=>void;onSave:()=>Promise<boolean>};

export function TargetPriceEditor({offer,currency,value,dirty,error,disabled,manufacturer,onChange,onSave}:Props){
  const input=useRef<HTMLInputElement>(null),saving=useRef(false),composing=useRef(false);
  const [busy,setBusy]=useState(false);
  const reference=manufacturerLabel(manufacturer);
  const hintId=useId(),errorId=useId();
  async function submit(){
    if(saving.current||disabled||!dirty||composing.current)return;
    saving.current=true;setBusy(true);
    try{
      if(await onSave())input.current?.blur();
    }
    finally{saving.current=false;setBusy(false);}
  }
  return <form className="target-price-editor" noValidate onSubmit={e=>{e.preventDefault();void submit();}}>
    <div className="price-input">
      <div className="target-amount" data-dirty={dirty}>
      <input ref={input} type="text" inputMode="decimal" aria-label={offer+' 目标网站价'}
        aria-describedby={[reference!=='未设置'?hintId:'',error?errorId:''].filter(Boolean).join(' ')||undefined} aria-invalid={!!error}
        placeholder="未设置" value={value} disabled={disabled&&!busy} readOnly={busy}
        onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}
        onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||composing.current||e.keyCode===229||e.repeat))e.preventDefault();}}
        onChange={e=>onChange(e.target.value)}/>
        <span className="target-currency">{currency}</span>
      </div>
      <button type="submit" className="text-button" disabled={disabled||busy||!dirty}>{busy?'保存中':value||!dirty?'保存':'清除'}</button>
    </div>
    {reference!=='未设置'&&<small id={hintId}>厂家控价 {reference}</small>}
    {error&&<div id={errorId} className="target-setting-error" role="alert">{error}</div>}
  </form>;
}
