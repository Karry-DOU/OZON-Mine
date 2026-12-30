/** Positive monetary values use decimal half-up: 0.5 rounds up, never bankers rounding. */
export const SALE_PRICE_ROUNDING='half-up-integer-v1' as const;
const MAX_PRICE=10_000_000_000;

function decimal(value:unknown):{n:bigint;d:bigint}|null{
  if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>MAX_PRICE)return null;
  const [coefficient,exponent='0']=String(value).toLowerCase().split('e');
  const [whole,fraction='']=coefficient.split('.');
  const power=Number(exponent)-fraction.length,n=BigInt(whole+fraction);
  return power>=0?{n:n*BigInt(10)**BigInt(power),d:BigInt(1)}:{n,d:BigInt(10)**BigInt(-power)};
}
function halfUp(n:bigint,d:bigint){
  const result=Number((BigInt(2)*n+d)/(BigInt(2)*d));
  return Number.isSafeInteger(result)&&result>0&&result<=MAX_PRICE?result:null;
}
export function roundSalePrice(value:unknown):number|null{
  const v=decimal(value);return v?halfUp(v.n,v.d):null;
}
/** Calculate the final sale price directly from the original decimal values.
 * This avoids both intermediate rounding and binary .5 boundary drift.
 */
export function targetSalePrice(target:unknown,promo:unknown,site:unknown):number|null{
  const t=decimal(target),p=decimal(promo),s=decimal(site);
  return t&&p&&s?halfUp(t.n*p.n*s.d,t.d*p.d*s.n):null;
}
export const integerSalePrice=(value:unknown):value is number=>
  typeof value==='number'&&Number.isSafeInteger(value)&&value>0&&value<=MAX_PRICE;
