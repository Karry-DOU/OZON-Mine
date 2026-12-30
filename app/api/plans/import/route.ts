import {importCluster} from '../../../../lib/cluster-label';
import {authorize,reply,failure,getStores,readState,stateRange,insertStates,withOperationsLock} from '../../../../lib/server';
import {normalizeImport,importPlan,identity,fingerprint,digest,type StopPolicy} from '../../../../lib/operations';
export async function POST(request:Request) {
  try {
    await authorize(request);
    const text=await request.text();if(text.length>500000)throw new Error('导入数据过大');
    const body=JSON.parse(text);
    if(!['preview','commit'].includes(body.mode)||!Array.isArray(body.rows)||!body.rows.length||body.rows.length>200)throw new Error('每次导入 1–200 行，请使用模板');
    const run=async()=>{
      const [stores,policies]=await Promise.all([getStores(),stateRange<StopPolicy>('stop:')]);
      const inventory=(await Promise.all(stores.map(async s=>((await readState<import('../../../../lib/inventory-types').StockSnapshot>('inventory:'+s.id))?.items||[]).map((r)=>({...r,storeId:s.id}))))).flat();
      const seen=new Set<string>(),entries:{key:string;value:unknown}[]=[],results:({line:number;state:string;message:string}&Partial<ReturnType<typeof normalizeImport>>)[]=[];
      for(let i=0;i<body.rows.length;i++) {
        try{
          if(!Array.isArray(body.rows[i]))throw new Error('无效的数据行');
          const row=normalizeImport(body.rows[i]);
          row.cluster=importCluster(row.cluster,inventory.filter(r=>r.storeId===row.storeId&&r.offer===row.offer).map(r=>r.cluster));
          const id=await digest(identity(row)),key='import:'+id,signature=fingerprint(row);
          if(seen.has(id))throw new Error('文件内同一批次、店铺、货号和集群重复，请合并后导入');seen.add(id);
          const existing=await readState<{signature:string;planId:string}>(key);
          if(existing){if(existing.signature!==signature)throw new Error('该批次行已导入且内容不同，请到补货计划更新；勿改批次号重复登记');results.push({line:i+2,...row,state:'duplicate',message:'已导入，跳过（含已归档计划）'});continue;}
          const plan=importPlan(row,'bulk-'+id,stores,inventory,policies);
          entries.push({key,value:{signature,planId:plan.id}},{key:'plan:'+plan.id,value:plan});
          results.push({line:i+2,...row,state:'ready',message:'可导入'});
        }catch(e){results.push({line:i+2,state:'error',message:e instanceof Error?e.message:String(e)});}
      }
      const checksum=await digest(JSON.stringify(body.rows));
      const errors=results.filter(r=>r.state==='error').length,duplicates=results.filter(r=>r.state==='duplicate').length;
      if(body.mode==='commit'){
        if(body.checksum!==checksum)throw new Error('预览数据已改变，请重新预览');
        if(errors)return reply({error:'导入未保存，请修正错误后重新预览',results},400);
        await insertStates(entries);
      }
      return reply({checksum,results,errors,duplicates,ready:results.length-errors-duplicates,committed:body.mode==='commit'});
    };
    return body.mode==='commit'?await withOperationsLock(run):await run();
  }catch(e){return failure(e);}
}
