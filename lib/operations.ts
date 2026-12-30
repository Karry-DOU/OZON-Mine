import {validatePlan, type Plan} from './replenishment.ts';

export type StopPolicy = {storeId:string; offer:string; stopped:boolean; reason:string; version:number; updatedAt:string};
export function reminderQueue(row:{status:string;plannedInbound?:number}){
  if(!['out','urgent','low'].includes(row.status))return null;
  return (row.plannedInbound??0)>0?'arranged':'pending';
}
export const stopKey = (storeId:string, offer:string) => 'stop:'+JSON.stringify([storeId,offer]);
export const applyStop = <T extends {quantity:number|null;status:string}>(projection:T, policy?:StopPolicy|null) => policy?.stopped ? {...projection, quantity:0, status:'paused', stop:policy} : {...projection,stop:null};
export const canOrder = (r:Pick<import('./inventory-types').InventoryRow,'stop'|'status'|'hasStock'|'unmapped'|'quantity'>) => !r.stop?.stopped && r.status!=='unknown' && r.hasStock && !r.unmapped && r.quantity!==null && Number.isInteger(r.quantity) && r.quantity>0;
export const importColumns = ['批次号','店铺ID','货号','集群','数量','预计到货日','状态','备注'];
export type ImportRow = {batch:string;storeId:string;offer:string;cluster:string;quantity:number;eta:string;status:string;note:string};
export const identity = (r:ImportRow) => JSON.stringify([r.batch,r.storeId,r.offer,r.cluster]);
export const fingerprint = (r:ImportRow) => JSON.stringify([r.batch,r.storeId,r.offer,r.cluster,r.quantity,r.eta,r.status,r.note]);
export async function digest(value:string) {return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');}

export function normalizeImport(cells:unknown[]):ImportRow {
  if(cells.length!==8) throw new Error('每行须有模板中的 8 列');
  const values=cells.map(v=>typeof v==='string'?v.trim():typeof v==='number'&&Number.isFinite(v)?String(v):'');
  const [batch,storeId,offer,cluster,qty,eta,status,note]=values;
  if(!batch||batch.length>100) throw new Error('批次号必填，最多 100 字');
  if(!/^\d+$/.test(qty)) throw new Error('数量必须是正整数');
  if(!['已安排','运输中'].includes(status)) throw new Error('导入状态只能为“已安排”或“运输中”');
  return {batch,storeId,offer,cluster,quantity:Number(qty),eta,status:status==='已安排'?'arranged':'shipped',note};
}
export function importPlan(row:ImportRow, id:string, stores:{id:string;name:string;enabled:boolean}[], inventory:{storeId:string;offer:string;cluster:string}[], policies:StopPolicy[], now=new Date()):Plan {
  const store=stores.find(s=>s.id===row.storeId&&s.enabled);
  if(!store) throw new Error('店铺 ID 不存在或未启用');
  if(policies.some(p=>p.storeId===row.storeId&&p.offer===row.offer&&p.stopped)) throw new Error('该货号已停售，请先恢复补货');
  if(!inventory.some(r=>r.storeId===row.storeId&&r.offer===row.offer&&r.cluster===row.cluster&&r.cluster!=='未映射集群')) throw new Error('货号与集群无法匹配，请使用映射表中的原值并先同步库存');
  return {...validatePlan({...row,id,storeName:store.name,received:0},null,now),externalBatch:row.batch};
}

// RFC 4180 fields, including escaped quotes and newlines inside quoted fields.
export function parseCsv(text:string, delimiter=','):string[][] {
  text=text.replace(/^\uFEFF/,'');const rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
    if(c==='"'){if(field||closed)throw new Error('CSV 引号格式错误');quoted=true;}
    else if(c===delimiter||c==='\n'||c==='\r'){row.push(field);field='';closed=false;if(c!==delimiter){if(c==='\r'&&text[i+1]==='\n')i++;rows.push(row);row=[];}}
    else {if(closed)throw new Error('CSV 引号后存在多余字符');field+=c;}
  }
  if(quoted)throw new Error('CSV 存在未闭合的引号');
  if(field||row.length||closed){row.push(field);if(row.some(v=>v!==''))rows.push(row);}
  return rows;
}
