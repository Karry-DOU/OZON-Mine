import {cents,type Entry} from './order-finance.ts';
import {parseCsv} from './operations.ts';
const clean=(s:unknown)=>String(s??'').trim();
const norm=(s:unknown)=>clean(s).toLowerCase().replace(/[\s,，.（）()_：:]/g,'');
const titles:Record<string,string>={
  'Логистика':'物流费','Обратная логистика':'逆向物流','Эквайринг':'收单手续费','Вознаграждение за продажу':'销售佣金',
  'Сумма реализации':'销售入账','Возврат реализации':'销售冲回','Выручка':'销售收入','Возврат выручки':'销售冲回',
  'Доставка до места выдачи':'末端配送','Баллы за скидки':'折扣积分','Программы партнёров':'合作伙伴计划',
  'Обработка возвратов':'退货处理','Хранение':'仓储费','Размещение товаров':'仓储费','Утилизация':'销毁处置',
};
function dateText(v:unknown){
  if(v instanceof Date)return v.toISOString().slice(0,10);
  return clean(v).replace(/^(\d{2})\.(\d{2})\.(\d{4}).*$/,'$3-$2-$1').slice(0,10);
}
function columns(row:unknown[]){
  const h=Array.from(row,norm);
  const index=(...names:string[])=>h.findIndex(s=>names.includes(s));
  return {
    id:index('计费id','计费编号','начислениеid','idначисления','accrualid','billingid','结算id','应计id','начисленияid'),
    total:h.findIndex(s=>/^(总金额|合计金额|金额合计|合计|总计|金额总计|суммаитого|итого|totalamount|total)(руб|₽|rub|卢布|cny|人民币|usd|美元|рублей)?$/.test(s)),
    name:index('计费类型','计费项目','费用类型','收费类型','начисление','типначисления','accrualtype','chargetype','应计类型'),
    sku:index('sku','ozonsku','商品sku','商品编号sku'),
    offer:index('货号','卖家货号','商品货号','商家货号','offerid','артикул','артикулпродавца','артикултовара','кодтоварапродавца','sellerarticle','sellersku'),
    currency:index('币种','货币','结算币种','валюта','валютарасчётов','currency'),
    day:index('计费日期','日期','计费时间','датаначисления','accrualdate','date'),
  };
}
function currencyName(s:string){
  if(/руб|₽|rub|卢布/i.test(s))return 'RUB';
  if(/人民币|cny/i.test(s))return 'CNY';
  if(/美元|usd/i.test(s))return 'USD';
  return /^[a-z]{3}$/i.test(s)?s.toUpperCase():'';
}
export function importRows(rows:unknown[][],fallback:string):Entry[]{
  const start=rows.slice(0,30).findIndex(r=>{const c=columns(r);return c.id>=0&&c.total>=0&&c.name>=0;});
  if(start<0)throw new Error('请使用计费明细表，需包含计费 ID、计费类型、总金额三列');
  const c=columns(rows[start]),out:Entry[]=[];
  const unit=currencyName(clean(rows[start][c.total]))||fallback;
  for(let i=start+1;i<rows.length;i++){
    const row=rows[i],id=clean(row[c.id]),kind=clean(row[c.name]);
    if(!row.some(cell=>clean(cell)))continue;
    if([id,kind,clean(row[0])].some(t=>/^(合计|总计|итого|всего|total|grand total)[:：]?$/i.test(t)))continue;
    if(typeof row[c.id]==='number'&&!Number.isSafeInteger(row[c.id]))throw new Error('第 '+(i+1)+' 行计费 ID 精度不足，请使用文本格式');
    const raw=clean(row[c.currency]),currency=raw?currencyName(raw):unit;
    if(!currency||!kind)throw new Error('第 '+(i+1)+' 行缺少有效的费用类型或币种');
    let total:number;
    try{total=cents(row[c.total]);}catch{throw new Error('第 '+(i+1)+' 行总金额无效，请核对原表');}
    out.push({id,serial:'行 '+(i+1),day:dateText(row[c.day]),currency,total,
      charges:[{name:Object.hasOwn(titles,kind)?titles[kind]:kind,sku:clean(row[c.sku]),amount:total,
        ...(clean(row[c.offer])?{offer:clean(row[c.offer])}:{})}]});
  }
  if(!out.length)throw new Error('报表中没有计费明细');
  return out;
}
export async function readFinanceFile(file:File,fallback:string){
  if(file.size>12*1024*1024)throw new Error('文件超过 12 MB，请按日期拆分');
  if(/\.csv$/i.test(file.name)){
    const text=await file.text();
    const separator=[';','\t',','].find(d=>text.split(/\r?\n/).slice(0,30).some(s=>{
      const cols=columns(s.replaceAll('"','').split(d));
      return cols.name>=0&&cols.id>=0&&cols.total>=0;
    }))??',';
    return importRows(parseCsv(text,separator),fallback);
  }
  if(!/\.xlsx$/i.test(file.name))throw new Error('请使用 XLSX 或 UTF-8 CSV');
  const {workbook}=await import('./workbook.ts');
  const book=await workbook();
  await book.xlsx.load(await file.arrayBuffer());
  for(const sheet of book.worksheets){
    const rows:unknown[][]=[];
    sheet.eachRow((row,n)=>{
      const values:unknown[]=[];
      row.eachCell((cell,i)=>{
        const v=cell.value;
        // Preserve zero-padded numeric identifiers without changing monetary values.
        if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&/^00+$/.test(cell.numFmt||'')){
          values[i-1]=String(v).padStart(Math.min(128,cell.numFmt.length),'0');
          return;
        }
        values[i-1]=v&&typeof v==='object'&&!(v instanceof Date)?('result' in v?v.result:cell.text):v;
      });
      rows[n-1]=values;
    });
    const dense=Array.from(rows,r=>r??[]);
    if(dense.slice(0,30).some(r=>{const c=columns(r);return c.id>=0&&c.name>=0&&c.total>=0;}))return importRows(dense,fallback);
  }
  throw new Error('未找到含计费 ID、计费类型、总金额的工作表');
}
