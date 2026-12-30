'use client';

import {useCallback,useState} from 'react';
import {Popover} from '@base-ui/react/popover';
import {CalendarDays} from 'lucide-react';
import {DayPicker} from 'react-day-picker';
import {zhCN} from 'date-fns/locale/zh-CN';
import 'react-day-picker/style.css';
import './filter-panels.css';

function localDate(value?:string){
  if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value))return undefined;
  const [year,month,day]=value.split('-').map(Number);
  return new Date(year,month-1,day,12);
}
function dateValue(date:Date){
  return [String(date.getFullYear()).padStart(4,'0'),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
type FilterDateProps={value:string; onValueChange:(value:string)=>void; label:string; required?:boolean; disabled?:boolean; min?:string; max?:string};
export function FilterDate({value,onValueChange,label,required,disabled,min,max}:FilterDateProps){
  const [open,setOpen]=useState(false),[container,setContainer]=useState<HTMLDialogElement|null>(null);
  const setTrigger=useCallback((node:HTMLButtonElement|null)=>setContainer(node?.closest('dialog')??null),[]);
  const selected=localDate(value),start=localDate(min),end=localDate(max);
  return <span className="work-filter-date">
    <input aria-label={label} type="date" value={value} min={min} max={max} required={required} disabled={disabled}
      onChange={event=>onValueChange(event.target.value)} onKeyDown={event=>{
        if(event.key==='ArrowDown'&&event.altKey){event.preventDefault();setOpen(true);}
      }}/>
    <Popover.Root open={open&&!disabled} onOpenChange={setOpen}>
      <Popover.Trigger ref={setTrigger} className="work-date-button" type="button" aria-label={'选择'+label} disabled={disabled}>
        <CalendarDays size={17} aria-hidden="true"/>
      </Popover.Trigger>
      <Popover.Portal container={container??undefined}>
        <Popover.Positioner className="work-filter-positioner" sideOffset={6} align="end" collisionPadding={8}>
          <Popover.Popup className="work-filter-panel work-date-panel" aria-label={label+'日历'}>
            <div className="work-date-scroll">
              <DayPicker mode="single" locale={zhCN} defaultMonth={selected} selected={selected} startMonth={start} endMonth={end}
                disabled={[...(start?[{before:start}]:[]),...(end?[{after:end}]:[])]}
                onSelect={date=>{if(date){onValueChange(dateValue(date));setOpen(false);}}}/>
              {!required&&value&&<button type="button" className="work-date-clear" onClick={()=>{onValueChange('');setOpen(false);}}>清空日期</button>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  </span>;
}
