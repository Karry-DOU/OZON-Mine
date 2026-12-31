import type {Line} from './cloud-source';
import type {RecordRow} from './lite-master';

export type FeeMatch='费用代码'|'俄文原名'|'原名冲突'|'未匹配';
type Match={via:FeeMatch;rule?:Line};

// Whitespace, punctuation, case and ё are part of the original value.
export function russian(value:unknown):string{
 return typeof value==='string'&&/\p{Script=Cyrillic}/u.test(value)?value:'';
}
export function accrualNames(response:unknown){
 const items=(response as {accrual_types?:unknown}|null)?.accrual_types;
 const names:Record<string,string>={},conflicts=new Set<string>();
 if(!Array.isArray(items))return names;
 for(const item of items){
  const id=String(item?.id??'');
  const name=russian(item?.description)||russian(item?.name);
  if(!/^[1-9]\d{0,11}$/.test(id)||!name||conflicts.has(id))continue;
  if(names[id]&&names[id]!==name){delete names[id];conflicts.add(id)}
  else names[id]=name;
 }
 return names;
}

export function feeMatcher(records:RecordRow[]){
 const rules=records.filter(r=>r.tab==='费用映射').map(r=>r.cells)
  .sort((a,b)=>String(a[5]??'').localeCompare(String(b[5]??'')));
 // Build a snapshot only for each distinct effective period requested.
 const cache=new Map<number,(code:string,name:string)=>Match>();
 return (day:string)=>{
  const end=rules.findIndex(r=>String(r[5]??'')>day);
  const cached=cache.get(end);
  if(cached)return cached;
  const codes=new Map<string,Line>(),explicit=new Map<string,Line>(),aliases=new Map<string,Line|null>();
  for(const row of end<0?rules:rules.slice(0,end)){
   if(row[0])codes.set(String(row[0]),row);
   else if(row[6])explicit.set(String(row[6]),row);
  }
  // Superseded spellings cease to be aliases when a code changes version.
  for(const row of codes.values()){
   const name=russian(row[6]);
   if(name)aliases.set(name,aliases.has(name)?null:row);
  }
  const lookup=(code:string,name:string):Match=>{
   const direct=codes.get(code);
   if(direct)return {via:'费用代码',rule:direct};
   const rule=explicit.get(name)??aliases.get(name);
   if(rule)return {via:'俄文原名',rule};
   return {via:rule===null?'原名冲突':'未匹配'};
  };
  cache.set(end,lookup);
  return lookup;
 };
}
