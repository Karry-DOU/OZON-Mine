'use client';
import {useId,useLayoutEffect,useRef,useState} from 'react';
import {manufacturerLabel,type ManufacturerPrice} from '../lib/price-editing';

type Props={offer:string;currency:string;hideUnit:boolean;value:string;dirty:boolean;error?:string;disabled:boolean;manufacturer?:ManufacturerPrice;
  onChange:(value:string)=>void;onSave:()=>Promise<boolean>};

export function TargetPriceEditor({offer,currency,hideUnit,value,dirty,error,disabled,manufacturer,onChange,onSave}:Props){
  const input=useRef<HTMLInputElement>(null),saving=useRef(false),composing=useRef(false);
  const hint=useRef<HTMLButtonElement>(null);
  const [busy,setBusy]=useState(false),[focused,setFocused]=useState(false);
  const reference=manufacturerLabel(manufacturer);
  const canFill=!!manufacturer&&manufacturer.currency===currency;
  const hintId=useId(),errorId=useId();

  // The top layer stays outside the scrollport's clipping mask and table layout.
  useLayoutEffect(()=>{
    const anchor=input.current?.closest('.price-input'),pop=hint.current;
    if(!focused||!anchor||!pop||busy||disabled)return;
    const grid=anchor.closest('.price-grid');
    function position(){
      if(!anchor||!pop)return;
      const box=anchor.getBoundingClientRect(),bounds=grid?.getBoundingClientRect();
      const frozen=grid?.querySelector('th:nth-child(2)')?.getBoundingClientRect();
      const visible=box.bottom>0&&box.top<innerHeight&&(!bounds||
        (box.bottom>(frozen?.bottom??bounds.top)&&box.top<bounds.bottom&&box.right>(frozen?.right??bounds.left)&&box.left<bounds.right));
      pop.style.visibility=visible?'visible':'hidden';
      const left=Math.min(innerWidth-pop.offsetWidth-8,Math.max(8,box.right-pop.offsetWidth));
      const top=box.bottom+pop.offsetHeight+12<innerHeight?box.bottom+7:box.top-pop.offsetHeight-7;
      pop.style.left=left+'px';pop.style.top=top+'px';
    }
    pop.showPopover?.();
    position();
    window.addEventListener('resize',position);
    document.addEventListener('scroll',position,true);
    return ()=>{
      window.removeEventListener('resize',position);
      document.removeEventListener('scroll',position,true);
      if(pop.isConnected)pop.hidePopover?.();
    };
  },[focused,busy,disabled,reference]);

  async function submit(){
    if(saving.current||disabled||!dirty||composing.current)return;
    saving.current=true;setBusy(true);
    try{
      if(await onSave())input.current?.blur();
    }
    finally{saving.current=false;setBusy(false);}
  }
  const showHint=reference!=='未设置'&&focused&&!busy&&!disabled;
  return <form className="target-price-editor" noValidate onSubmit={e=>{e.preventDefault();void submit();}}>
    <div className="price-input" data-dirty={dirty}>
      <div className="target-amount" onFocus={()=>setFocused(true)}
        onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFocused(false)}}>
        <input ref={input} type="text" inputMode="decimal" aria-label={offer+' 目标网站价 '+currency}
          aria-describedby={[showHint?hintId:'',error?errorId:''].filter(Boolean).join(' ')||undefined} aria-invalid={!!error}
          placeholder="—" value={value} disabled={disabled&&!busy} readOnly={busy}
          onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}
          onKeyDown={e=>{
            if(e.key==='Enter'&&(e.nativeEvent.isComposing||composing.current||e.keyCode===229||e.repeat))e.preventDefault();
            if(e.key==='Escape'&&!composing.current)e.currentTarget.blur();
          }}
          onChange={e=>onChange(e.target.value)}/>
        {!hideUnit&&<span className="target-currency">{currency||'?'}</span>}
        {showHint&&<button ref={hint} id={hintId} type="button" popover="manual" className="manufacturer-reference"
          disabled={!canFill} title={canFill?'填入目标价，仍需保存':'币种不同，仅供参考'}
          onMouseDown={e=>e.preventDefault()}
          onClick={()=>{
            if(!canFill||disabled||busy)return;
            onChange(String(manufacturer.amount));
            input.current?.focus({preventScroll:true});
          }}>
          厂家控价 <strong>{reference}</strong>{canFill&&<span>填入</span>}
        </button>}
      </div>
      {(dirty||busy)&&<button type="submit" className="text-button" disabled={disabled||busy}>{busy?'保存中':value.trim()?'保存':'清除'}</button>}
    </div>
    {error&&<div id={errorId} className="target-setting-error" role="alert">{error}</div>}
  </form>;
}
