import {workbook} from './workbook.ts';
import {checkModels,type Driver,type Inputs,type SheetModel} from './sheet-profit.ts';

export async function openProfitWorkbook(file:File){
  if(!/\.xlsx$/i.test(file.name)||file.size>20*1024*1024)throw new Error('请选择 20 MB 以内的利润测算 .xlsx 原表');
  // ExcelJS cannot decode Excel's colour filters. Table display filters do not affect cell values.
  const {default:Zip}=await import('jszip');
  const zip=await Zip.loadAsync(await file.arrayBuffer());
  for(const table of zip.file(/^xl\/tables\/[^/]+\.xml$/i)){
    const xml=await table.async('string');
    zip.file(table.name,xml.replace(/<autoFilter\b[^>]*>[\s\S]*?<\/autoFilter>/g,''));
  }
  const book=await workbook();await book.xlsx.load(await zip.generateAsync({type:'arraybuffer'}));
  return book;
}
export async function readProfitWorkbook(file:File,store:string,catalog:{offer:string;promoCurrency:string}[]){
  const book=await openProfitWorkbook(file);
  const main=book.getWorksheet('01 利润测算'),params=book.getWorksheet('04 参数表'),comm=book.getWorksheet('02 Ozon佣金表'),routes=book.getWorksheet('03 Ozon物流费率');
  if(!main||!params||!comm||!routes)throw new Error('缺少原表的利润测算、参数、佣金或物流工作表');
  const value=(cell:import('exceljs').Cell)=>cell.type===6?cell.result:cell.value;
  const products=new Map(catalog.map(r=>[r.offer,r.promoCurrency]));
  const skuRows=new Map<string,number>();
  for(let i=49;i<=params.rowCount;i++){
    const sku=value(params.getCell(i,1));
    if(sku!=null){const k=String(sku);skuRows.set(k,skuRows.has(k)?0:i);}
  }
  const models:SheetModel[]=[];let skipped=0;
  for(let i=2;i<=main.rowCount;i++){
    const m=(c:number)=>value(main.getCell(i,c));
    if(String(m(1)??'').trim().toLowerCase()!==store.trim().toLowerCase())continue;
    const offer=String(m(5)??'').trim();
    if(!offer||products.get(offer)!=='RUB'){skipped++;continue;}
    const index=skuRows.get(String(m(4)));
    if(!index)throw new Error(offer+' 缺少唯一的 SKU 参数行');
    const par=(c:number)=>value(params.getCell(index,c));
    const inputs:Inputs={};
    const put=(key:Driver,v:unknown,pct=false)=>{if(typeof v==='number'&&Number.isFinite(v))inputs[key]=pct?Number((v*100).toFixed(10)):v;};
    put('purchase',m(18));put('fx',m(23));put('ads',m(24),true);put('returns',m(25),true);
    put('inbound',par(7));put('scrap',par(9),true);put('commissionRefund',par(10),true);put('acquiring',par(5),true);put('acquiringRefund',par(11),true);
    put('adsBase',par(12));put('adsBalance',par(13),true);put('remit',par(14),true);put('tax',par(6),true);put('handover',par(22));put('last',par(23));put('reverse',par(26));put('returnExtra',par(27));
    const mode=m(7),cat=m(46),route=m(48),override=par(24);
    if(typeof override==='number'){for(const k of ['low','mid','high','top'] as const)put(k,override,true);}
    else if(typeof cat==='number'&&Number.isInteger(cat)&&cat>0&&String(value(comm.getCell(cat+3,1)))===String(m(8))){
      const rate=(col:number)=>value(comm.getCell(cat+3,col));
      if(mode==='realFBS'){
        for(const key of ['low','mid','high'] as const)put(key,rate(14),true);
        put('top',Number(rate(15))>0?rate(15):rate(14),true);
      }else{
        const col=mode==='FBS'?8:5;
        put('low',rate(col),true);put('mid',rate(col+1),true);put('high',rate(col+2),true);put('top',rate(col+2),true);
      }
    }
    const fixed=par(25);
    if(typeof fixed==='number'){put('routeLow',fixed);put('routeHigh',fixed);}
    else if(mode!=='realFBS'&&typeof route==='number'&&Number.isInteger(route)&&route>0){
      const rr=(col:number)=>value(routes.getCell(route+7,col));
      if(rr(1)===m(20)&&rr(2)===m(21)&&rr(3)===m(47)){put('routeLow',rr(6));put('routeHigh',rr(7));}
    }
    if(inputs.fx===undefined||inputs.ads===undefined)throw new Error(offer+' 缺少公式缓存，请先在 Excel 重算并保存');
    models.push({offer,inputs});
  }
  if(!models.length)throw new Error('未找到与所选店铺名称、货号及 RUB 币种匹配的记录，请先同步价格');
  return {models:checkModels(models,catalog),skipped};
}
