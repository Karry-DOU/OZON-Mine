'use client';

import {Children, isValidElement, useCallback, useState, type ReactNode} from 'react';
import {Select} from '@base-ui/react/select';
import {Check, ChevronDown} from 'lucide-react';
import './filter-panels.css';

type Option = {value:string; label:string; disabled?:boolean};
type ChoiceProps = {label?:string; className?:string; disabled?:boolean; required?:boolean; name?:string};

function optionRecords(children:ReactNode):Option[] {
  return Children.toArray(children).flatMap(child=>{
    if(!isValidElement<{value?:string|number; children?:ReactNode; disabled?:boolean; label?:string}>(child)||child.type!=='option')return [];
    const label=child.props.label??Children.toArray(child.props.children).join('');
    return [{value:String(child.props.value??label),label,disabled:child.props.disabled}];
  });
}

type ChoiceListProps = ChoiceProps & {options:Option[]; value:string|string[]; onPick:(value:string[])=>void; multiple?:boolean; summary?:string};
function ChoiceList({options,value,onPick,multiple=false,label,className,disabled,required,name,summary}:ChoiceListProps){
  const [container,setContainer]=useState<HTMLDialogElement|null>(null);
  const setTrigger=useCallback((node:HTMLButtonElement|null)=>setContainer(node?.closest('dialog')??null),[]);
  const current=Array.isArray(value)?value:[value];
  const selected=options.find(option=>option.value===current[0]);
  return <Select.Root<string,boolean> multiple={multiple} value={value} disabled={disabled} required={required} name={name}
    items={options} modal={false} onValueChange={next=>{if(next!==null)onPick(Array.isArray(next)?next:[next]);}}>
    <Select.Trigger type="button" ref={setTrigger}
      className={['work-filter-trigger',className].filter(Boolean).join(' ')} aria-label={label}>
      <span>{summary??selected?.label??options[0]?.label??'请选择'}</span><ChevronDown size={15} aria-hidden="true"/>
    </Select.Trigger>
    <Select.Portal container={container??undefined}>
      <Select.Positioner className="work-filter-positioner" align="start" sideOffset={6} collisionPadding={8} alignItemWithTrigger={false}>
        <Select.Popup className="work-filter-panel">
          <Select.List className="work-filter-options" aria-label={label}>
            {options.map((option,index)=><Select.Item className="work-filter-option" key={option.value+'-'+index}
              value={option.value} label={option.label} disabled={option.disabled}>
              <Select.ItemText>{option.label}</Select.ItemText>
              <Select.ItemIndicator><Check size={16} aria-hidden="true"/></Select.ItemIndicator>
            </Select.Item>)}
          </Select.List>
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  </Select.Root>;
}

type FilterSelectProps=Omit<ChoiceProps,'label'>&{'aria-label'?:string; value?:string|number; onValueChange:(value:string)=>void; children:ReactNode};
export function FilterSelect({children,value,onValueChange,'aria-label':label,...props}:FilterSelectProps){
  return <ChoiceList {...props} label={label} options={optionRecords(children)} value={String(value??'')} onPick={values=>onValueChange(values[0])}/>;
}

export function FilterMultiSelect({options,value,onValueChange,label,disabled}:{
  options:Option[]; value:string[]; onValueChange:(value:string[])=>void; label:string; disabled?:boolean;
}){
  const picked=options.filter(option=>value.includes(option.value));
  const summary=picked.length===1?picked[0].label:picked.length?'已选 '+picked.length+' 家店铺':'选择店铺';
  return <ChoiceList multiple options={options} value={value} onPick={onValueChange} summary={summary} label={label} disabled={disabled}/>;
}
