export type TargetSetting={offer:string;amount:number|null;currency:string};
export type TargetDraft={offer:string;value:string;currency:string};

export function dirtyTargets(rows:{offer:string;siteCurrency:string}[],drafts:Map<string,string>,saved:Map<string,TargetSetting>){
  const dirty:TargetDraft[]=[];
  for(const {offer,siteCurrency:currency} of rows){
    const value=drafts.get(offer);
    if(value===undefined)continue;
    const previous=saved.get(offer);
    try{
      if(settingAmount(value)===(previous?.currency===currency?previous.amount:null))continue;
    }catch{/* Invalid drafts stay editable and receive a per-row validation message on save. */}
    dirty.push({offer,value,currency});
  }
  return dirty;
}

export async function saveTargetDrafts(writer:ReturnType<typeof targetSettingWriter>,entries:TargetDraft[]){
  const saved=new Map<string,TargetSetting>(),errors=new Map<string,string>();
  for(const {offer,value,currency} of entries){
    try{
      const result=await writer.save(offer,value,currency);
      if(result)saved.set(offer,result);
      else errors.set(offer,'正在保存，请稍后重试');
    }catch(e){errors.set(offer,e instanceof Error?e.message:'保存失败，请重试');}
  }
  return {saved,errors};
}
export type ManufacturerPrice={offer:string;amount:number;currency:'RUB'};
export type ManufacturerChange={offer:string;amount:number|null};

export function settingAmount(raw:string,label='目标价'):number|null{
  const value=raw.trim();
  if(!value)return null;
  const amount=Number(value);
  if(!/^\d+(\.\d{1,2})?$/.test(value)||!Number.isFinite(amount)||amount<=0||amount>1e10)
    throw new Error(label+'须大于零且不超过 100 亿，最多两位小数');
  return amount;
}

export function manufacturerLabel(value:ManufacturerPrice|undefined){
  return value?.currency==='RUB'&&Number.isFinite(value.amount)&&value.amount>0
    ?value.amount.toLocaleString('zh-CN',{maximumFractionDigits:2})+' ₽':'未设置';
}

// A synchronous gate protects both Enter and button submissions, before React rerenders.
// This writer only saves workbench settings; it has no Ozon price-write operation.
export function targetSettingWriter(send:(body:TargetSetting&{action:'target'})=>Promise<unknown>){
  let busy=false;
  return {get busy(){return busy;},async save(offer:string,raw:string,currency:string):Promise<TargetSetting|null>{
    if(busy)return null;
    const amount=settingAmount(raw);
    if(!currency)throw new Error('请同步并核对货号币种后再保存');
    busy=true;
    try{const setting={offer,amount,currency};await send({action:'target',...setting});return setting;}
    finally{busy=false;}
  }};
}

export function manufacturerChanges(lines:{offer:string;amount:number|null}[],drafts:string[]):ManufacturerChange[]{
  return lines.flatMap((line,i)=>{
    const amount=settingAmount(drafts[i]??'',line.offer+' 的厂家控价');
    return amount===line.amount?[]:[{offer:line.offer,amount}];
  });
}
