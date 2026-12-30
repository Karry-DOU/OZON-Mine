import {adDate,addMetrics,parseAllPromotion,type AdMetrics} from './ads-model.ts';
import {AdReportError} from './ads-recovery.ts';

type Window={from:string;to:string};
type Result={next:'csv'}|{next:'done';rows:ReturnType<typeof parseAllPromotion>;empty:boolean};
const csvHeaders=['Дата','Продвижение','Расход, ₽','Продажи из поиска, ₽','Продажи из рекомендаций, ₽','Заказы из поиска','Заказы из рекомендаций'];
const csvKeys=['date','is_enabled','expense','sales_from_search','sales_from_recommendation','orders_from_search','orders_from_recommendation'];
function invalidCsv():never{throw new AdReportError('REPORT_FORMAT','全商品推广 CSV 格式无法确认，明细仍待核实','csv:unrecognized');}

// Parse only the documented daily all-product report, with quoted CSV fields.
function csvRecords(text:string){
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false;
 const finishCell=()=>{row.push(cell.trim());cell='';closed=false;};
 const finishRow=()=>{finishCell();if(row.some(Boolean))rows.push(row);row=[];};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=ch;continue;}
  if(ch===';'){finishCell();continue;}
  if(ch==='\r'||ch==='\n'){if(ch==='\r'&&text[i+1]==='\n')i++;finishRow();continue;}
  if(ch==='"'){if(cell.trim()||closed)invalidCsv();cell='';quoted=true;continue;}
  if(closed&&!/\s/.test(ch))invalidCsv();cell+=ch;
 }
 if(quoted)invalidCsv();if(cell||row.length)finishRow();return rows;
}
function parseCsv(raw:unknown,window:Window){
 if(typeof raw!=='string'||!raw.trim())invalidCsv();
 const records=csvRecords(raw.replace(/^\uFEFF/,''));
 const title=records[0]?.join(';')||'';
 const period=title.match(/Период\s+(\d{2}\.\d{2}\.\d{4})\s*-\s*(\d{2}\.\d{2}\.\d{4})/);
 if(!title.includes('Оплата за заказ (все товары). Отчёт по товарам')||!period)invalidCsv();
 if(adDate(period[1])!==window.from||adDate(period[2])!==window.to)throw new AdReportError('REPORT_PERIOD','全商品推广 CSV 的统计区间不匹配，未使用该报表','csv:period-mismatch');
 const header=records[1];if(!header||csvHeaders.some(h=>header.filter(x=>x===h).length!==1))invalidCsv();
 const indices=csvHeaders.map(h=>header.indexOf(h));
 const rows=records.slice(2).map(row=>{
  if(row.length!==header.length)invalidCsv();
  return Object.fromEntries(csvKeys.map((key,i)=>[key,row[indices[i]]]));
 });
 return parseAllPromotion({rows});
}

export function allPromotionDailySpend(campaigns:{id:string;type:string}[],daily:(AdMetrics&{campaignId:string;date:string})[],window:Window){
 const ids=new Set(campaigns.filter(c=>c.type==='ALL_SKU_PROMO').map(c=>c.id));
 const rows=daily.filter(r=>ids.has(r.campaignId)&&r.date>=window.from&&r.date<=window.to);
 return rows.length?addMetrics(rows).spend:null;
}

export function readAllPromotionReport(raw:unknown,format:'json'|'csv',window:Window,dailySpend:number|null):Result{
 let rows:ReturnType<typeof parseAllPromotion>;
 if(format==='csv')rows=parseCsv(raw,window);
 else{
  try{rows=parseAllPromotion(raw);}catch(error){
   if(error instanceof AdReportError&&error.code==='EMPTY_REPORT')return {next:'csv'};
   throw error;
  }
 }
 const seen=new Set<string>();
 for(const row of rows){
  if(row.date<window.from||row.date>window.to)throw new AdReportError('REPORT_PERIOD','全商品推广报表日期超出请求范围','rows:out-of-period');
  if(seen.has(row.date))throw new AdReportError('REPORT_DUPLICATE','全商品推广报表日期重复，未重复计算','rows:duplicate-date');
  seen.add(row.date);
 }
 if(!rows.length&&dailySpend!==0)throw new AdReportError('REPORT_MISMATCH',dailySpend===null?'专用报表无明细，且缺少同周期日报花费，仍待核实':'全商品推广日报有花费，但专用报表无明细，请核对 Ozon 报表','empty-report:daily-spend-'+(dailySpend===null?'unknown':'nonzero'));
 return {next:'done',rows,empty:rows.length===0};
}
