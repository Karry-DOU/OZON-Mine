import {priceDirection} from '../lib/operating-day';
import {roundSalePrice} from '../lib/price-rounding';

type Props={current:number|null;required:number|null;currency:string};

export function PromoPrice({current,required,currency}:Props){
  const rounded=roundSalePrice(required);
  const direction=priceDirection(roundSalePrice(current),rounded);
  const amount=rounded===null?'—':rounded.toLocaleString('zh-CN',{maximumFractionDigits:0})+' '+(currency||'币种待核对');
  return <><strong className={'price-required target-'+direction.kind}>{amount}</strong>
    <small className={'price-direction target-'+direction.kind}>{direction.label}</small></>;
}
