type Shop = {id:string; name:string; enabled:boolean; keyConfigured:boolean};
type Part = 'recent' | 'comparison' | 'stock';
type Result = {error?:string; busy?:boolean; cooldown?:boolean; cached?:boolean; ok?:boolean};
const labels = {recent:'近期销量', comparison:'同期销量', stock:'库存'};

// One bounded request per shop and window. A failed comparison must not
// discard recent orders or prevent other shops from refreshing.
export async function refreshClusters(
  shops:Shop[],
  request:(id:string,part:Part)=>Promise<Result>,
  progress:(value:number,label:string)=>void,
) {
  const active=shops.filter(s=>s.enabled && s.keyConfigured);
  if(!active.length)throw Error('未配置可用的 Seller API');
  const errors:string[]=[];
  const parts:Part[]=['recent','stock','comparison'];
  let completed=0;
  for(const part of parts)for(const shop of active){
    const label=shop.name+' · '+labels[part];
    progress(completed++/(active.length*parts.length),label);
    try{
      const result=await request(shop.id,part);
      const error=result.error || (result.busy?'已有任务，请稍后刷新':result.cooldown?'接口限流，请稍后重试':
        !result.cached&&!result.ok?'未确认完成':'');
      if(error)errors.push(label+'：'+error);
    }catch(e){
      errors.push(label+'：'+(e instanceof Error?e.message:'请求失败'));
    }
  }
  return errors;
}
