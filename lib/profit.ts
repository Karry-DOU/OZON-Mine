export const fees = [
  {key:'purchase', label:'采购成本'},
  {key:'inbound', label:'头程运费'},
  {key:'commission', label:'平台佣金率'},
  {key:'transport', label:'FBO 正向物流'},
  {key:'delivery', label:'末端配送费'},
  {key:'acquiring', label:'支付手续费'},
  {key:'other', label:'其他单件费用'},
  {key:'packing', label:'打包成本'},
] as const;
export type Fee = typeof fees[number]['key'];
export type Amounts = Partial<Record<Fee, number | null>>;
export type FeeRecord = {offer:string; currency:string; overrides:Amounts};
export type FeeItem = {offer:string; promoCurrency:string; apiFees?:Amounts};
export type CostChange={offer:string;currency:string;mode:'sheet'|'simple';changes:Partial<Record<'purchase'|'inbound'|'packing',number>>};
export function verifyCostChanges(raw:unknown,products:FeeItem[],sheetOffers:Set<string>):CostChange[]{
  if(!Array.isArray(raw)||!raw.length||raw.length>1000)throw Error('每次可更新 1 至 1000 个货号');
  const units=new Map(products.map(p=>[p.offer,p.promoCurrency]));
  const seen=new Set<string>();
  return raw.map(record=>{
    const offer=record?.offer;
    const unit=units.get(offer);
    if(!unit||seen.has(offer))throw Error('货号重复或缺少促销价币种，请刷新后重试');
    seen.add(offer);
    const mode=unit==='RUB'&&sheetOffers.has(offer)?'sheet':'simple';
    const currency=mode==='sheet'?'CNY':unit;
    if(mode!==record.mode||record.currency!==currency)throw Error(offer+' 的测算方式或币种已变化，请刷新后重试');
    if(!record.changes||!Object.keys(record.changes).length)throw Error(offer+' 缺少成本');
    const changes:CostChange['changes']={};
    for(const [key,value] of Object.entries(record.changes)){
      if(key!=='purchase'&&key!=='inbound'&&key!=='packing')throw Error('仅支持修改采购、打包成本和头程运费');
      changes[key]=feeNumber(value,key);
    }
    return {offer,currency,mode,changes};
  });
}
export const feeHeaders = ['店铺ID','货号','币种',...fees.map(f=>f.key==='commission'?f.label+'（%）':f.label)];
const cents = (n:number)=>Math.round((n+Number.EPSILON)*100);
export function feeNumber(value:unknown,key:Fee):number {
  const max=key==='commission'?100:1e10;
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>max||Number(value.toFixed(2))!==value)
    throw new Error((fees.find(f=>f.key===key)?.label||key)+'须为 0 至 '+max+' 的数，最多两位小数');
  return value;
}
export function apiFeeDefaults(commission:Record<string,unknown>|null|undefined, acquiring:unknown, currency:string):Amounts {
  const result:Amounts={};
  function take(key:Fee,v:unknown) {
    if(typeof v!=='number'&&!(typeof v==='string'&&/^\d+(\.\d+)?$/.test(v)))return;
    try { result[key]=feeNumber(Number(v),key); } catch { /* Unsupported amounts require manual entry. */ }
  }
  take('commission',commission?.sales_percent_fbo);
  if(currency==='RUB'){
    take('transport',commission?.fbo_direct_flow_trans_max_amount);
    take('delivery',commission?.fbo_deliv_to_customer_amount);
    take('acquiring',acquiring);
  }
  return result;
}
export function amountsFor(row:FeeItem,record?:FeeRecord):Amounts {
  const result={...row.apiFees};
  if(record?.currency===row.promoCurrency){
    for(const {key} of fees)if(record.overrides[key]!=null)result[key]=record.overrides[key];
  }
  return result;
}
export function estimate(revenue:number|null,amounts:Amounts) {
  const valid=revenue!==null&&Number.isFinite(revenue)&&revenue>0;
  const charges:Amounts={};
  let total=0,complete=true;
  for(const {key} of fees){
    const value=key==='packing'?(amounts[key]??0):amounts[key];
    const amount=value==null?null:key==='commission'?(valid?cents(revenue*value/100):null):cents(value);
    charges[key]=amount===null?null:amount/100;
    if(amount===null)complete=false;
    else total+=amount;
  }
  const profit=valid&&complete?(cents(revenue)-total)/100:null;
  return {charges,total:complete?total/100:null,profit,margin:valid&&profit!==null?profit/revenue*100:null};
}
export function checkFeeRecords(raw:unknown,products:FeeItem[]):FeeRecord[] {
  if(!Array.isArray(raw)||raw.length<1||raw.length>1000)throw new Error('每次请保存 1 至 1000 个货号');
  const units=new Map(products.map(p=>[p.offer,p.promoCurrency]));
  const seen=new Set<string>();
  return raw.map((v,i)=>{
    try{
      if(!v||typeof v.offer!=='string'||!units.has(v.offer))throw new Error('当前店铺找不到该货号');
      if(!v.currency||units.get(v.offer)!==v.currency)throw new Error('币种与卖家促销价不符');
      if(seen.has(v.offer))throw new Error('货号重复');
      seen.add(v.offer);
      if(!v.overrides||typeof v.overrides!=='object'||Array.isArray(v.overrides)||!Object.keys(v.overrides).length)throw new Error('费用为空');
      const overrides:Amounts={};
      for(const [k,n] of Object.entries(v.overrides)){
        const field=fees.find(f=>f.key===k);
        if(!field)throw new Error('未知费用列');
        overrides[field.key]=n===null?null:feeNumber(n,field.key);
      }
      return {offer:v.offer,currency:v.currency,overrides};
    }catch(e){throw new Error('记录 '+(i+1)+'（'+String(v?.offer??'')+'）'+(e as Error).message);}
  });
}
export function feeImportRows(rows:unknown[][],store:string):FeeRecord[] {
  const [head,...body]=rows;
  // Templates exported before packing was tracked have one less column.
  if(!head||![feeHeaders.length,feeHeaders.length-1].includes(head.length)||feeHeaders.slice(0,head.length).some((h,i)=>head[i]!==h))throw new Error('请使用费用模板，保留表头和列顺序');
  const updates:FeeRecord[]=[];
  for(const [i,row] of body.entries()){
    if(!row.some(v=>v!=null&&v!==''))continue;
    const line='第 '+(i+2)+' 行';
    if(row.length>head.length)throw new Error(line+'超出模板列数');
    if(String(row[0]).trim()!==store)throw new Error(line+'店铺 ID 与当前店铺不符');
    if(typeof row[1]!=='string'||!row[1].trim())throw new Error(line+'货号须为文本');
    const overrides:Amounts={};
    for(const [j,{key}] of fees.entries()){
      const v=row[j+3];
      if(v==null||v===''||(typeof v==='string'&&!v.trim()))continue;
      if(typeof v!=='number'&&!(typeof v==='string'&&/^\d+(\.\d+)?$/.test(v.trim())))throw new Error(line+'费用须为数值，佣金率按 15 表示 15%');
      try{overrides[key]=feeNumber(Number(v),key);}catch(e){throw new Error(line+(e as Error).message);}
    }
    if(Object.keys(overrides).length)updates.push({offer:row[1].trim(),currency:String(row[2]??'').trim().toUpperCase(),overrides});
  }
  if(!updates.length)throw new Error('请至少填写一项费用，空白单元格会跳过');
  return updates;
}
