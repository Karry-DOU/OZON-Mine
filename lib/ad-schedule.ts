export const hour=3600000;
export const beijing='Asia/Shanghai' as const;
export type Slot={days:number[];start:number;end:number;fullDay?:true};
export type Timing={zone:typeof beijing;slots:Slot[]};
export type Ad={id:string;title:string;state:string;payment:string;type:string;autoStopped?:boolean;autoCreated?:boolean};
export const running='CAMPAIGN_STATE_RUNNING',inactive='CAMPAIGN_STATE_INACTIVE';
export const days=['一','二','三','四','五','六','日'];
export const hh=(n:number)=>String(n).padStart(2,'0')+':00';
export function describe(s:Slot){
 const d=s.days.join('');
 return (d==='1234567'?'每天':d==='12345'?'周一至周五':d==='67'?'周末':'周'+s.days.map(i=>days[i-1]).join('、'))+' '+hh(s.start)+' – '+(s.end<=s.start?'次日 ':'')+hh(s.end);
}
export function eligible(c?:Ad):c is Ad{
 return !!c&&/^[1-9]\d{0,19}$/.test(c.id)&&c.type==='SKU'&&c.payment==='CPC'&&!c.autoStopped&&!c.autoCreated&&[running,inactive].includes(c.state);
}
function weekly(t:Timing){
 if(t?.zone!==beijing)throw Error('定时投放已统一使用北京时间，请刷新后重试');
 if(!Array.isArray(t.slots)||!t.slots.length||t.slots.length>8)throw Error('请设置 1 至 8 个投放时段');
 const result=Array<boolean>(168).fill(false);
 for(const {start,end,days,fullDay} of t.slots){
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||start>23||end<0||end>24||(start===end&&fullDay!==true))throw Error('开始和结束时间须为不同的整点');
  if(!Array.isArray(days)||!days.length||days.length>7)throw Error('每个时段至少选择一天');
  for(const d of days){
   if(!Number.isInteger(d)||d<1||d>7)throw Error('星期无效');
   for(let h=start;h<(end>start?end:end+24);h++){
    const i=((d-1)*24+h)%168;
    if(result[i])throw Error('投放时段重复，请检查跨天设置');
    result[i]=true;
   }
  }
 }
 if(result.every(Boolean))throw Error('请至少保留一个不投放的时段');
 return result;
}
export function timing(t:Timing):Timing{
 weekly(t);
 return {zone:t.zone,slots:t.slots.map(({start,end,days})=>({start,end,days:[...days].sort(),...(start===end?{fullDay:true as const}:{})}))};
}
// Beijing is UTC+8. Unix epoch was Thursday.
export function windowAt(t:Timing,now:number){
 const slots=weekly(t),utc=Math.floor(now/hour),i=(utc+72+8)%168;
 const on=slots[i];let back=0,next=1;
 while(slots[(i-back+167)%168]===on)back++;
 while(slots[(i+next)%168]===on)next++;
 return {on,stamp:(utc-back)*hour,next:(utc+next)*hour};
}
export type Event={at:number;name:string;id:string;action:string;message:string;alert:boolean};
export type Campaign={id:string;title:string;last?:{stamp:number;ok:boolean;message:string;attempt?:number;uncertain?:boolean}};
export type Rule=Timing&{id:string;enabled:boolean;startAt?:number;ads:Campaign[];seller:string;account:string;changedBy:string};
export type Book={version:string;rules:Rule[];log:Event[]};
export function pending(r:Rule,now:number){
 if(!r.enabled||now<(r.startAt??0))return [];
 const w=windowAt(r,now);
 return r.ads.filter(a=>a.last?.stamp!==w.stamp||(!a.last.ok&&(a.last.attempt??0)<Math.floor(now/hour)*hour));
}
export function decision(c:Ad|undefined,on:boolean,unconfirmed=false){
 if(!eligible(c))return 'blocked';
 if(c.state===(on?running:inactive))return 'matched';
 if(on&&unconfirmed)return 'check';
 return 'send';
}
export function validateSelection(input:unknown,available:Ad[],occupied:string[]):Campaign[]{
 if(!Array.isArray(input)||!input.length||input.length>20||new Set(input).size!==input.length)throw Error('请选择 1 至 20 个不同的活动');
 return input.map(id=>{
  const c=available.find(a=>a.id===id);
  if(!eligible(c))throw Error('活动不可用，请刷新活动列表');
  if(occupied.includes(id))throw Error('同一活动只能绑定一条规则');
  return {id:c.id,title:c.title.slice(0,120)};
 });
}
