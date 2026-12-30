export type DeliveryRule={storeId:string;clientId:string;offer:string;minimum:number};
export const deliveryPrefix='delivery-min:';
export function deliveryKey(p:Pick<DeliveryRule,'storeId'|'clientId'|'offer'>){
  return deliveryPrefix+JSON.stringify([p.storeId,p.clientId,p.offer.trim()]);
}
export function validMinimum(n:unknown){
  return n===null||typeof n==='number'&&Number.isInteger(n)&&n>0&&n<=1000000;
}
export function withMinimum<T extends {quantity:number|null}>(projection:T,minimum?:number){
  const quantity=projection.quantity;
  return {...projection,minimum:minimum??null,quantity:quantity!==null&&quantity>0&&minimum?Math.max(quantity,minimum):quantity};
}
