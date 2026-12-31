import type {Fact} from './lite-master';

export type PendingFee={
 key:string;code:string;name:string;label:string;reason:string;first:string;last:string;
 original:number;effective:number;items:Fact[];
};
export function pendingFees(facts:Fact[],store='',query=''){
 const result=new Map<string,PendingFee>();
 for(const fact of facts){
  if(fact.via!=='未匹配'&&fact.via!=='原名冲突')continue;
  const [shop,day,id,sku,,type,amount,value]=fact.cells;
  const code=String(type||''),name=fact.originalName||'',label=fact.label;
  if(store&&shop!==store)continue;
  if(query&&![id,sku,code,name,label].some(v=>String(v??'').includes(query)))continue;
  const reason=fact.via==='原名冲突'?'原名对应多个代码':!name?code?'未取得俄文原名':'缺少代码和原名':'无生效规则';
  const key=JSON.stringify([code,name,name||code?'':label,reason]);
  const item:PendingFee=result.get(key)??{key,code,name,label,reason,first:String(day),last:String(day),original:0,effective:0,items:[]};
  item.items.push(fact);
  if(String(day)<item.first)item.first=String(day);
  if(String(day)>item.last)item.last=String(day);
  item.original+=Math.round(Number(amount)*100);
  item.effective+=Math.round(Number(value)*100);
  result.set(key,item);
 }
 return [...result.values()].sort((a,b)=>b.items.length-a.items.length||Math.abs(b.effective)-Math.abs(a.effective));
}
