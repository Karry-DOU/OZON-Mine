import JSZip from 'jszip';
export {ledgerWorkbook} from './ledger-excel';
type Fx={today:string;manual:string[];rates:Record<string,number>;calendar:Record<string,string>};
const sheetName='每日汇率';
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function download(blob:Blob,name:string){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

export async function template(data:Fx,period:string){
  const ExcelJS=await import('exceljs');
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet(sheetName,{views:[{state:'frozen',ySplit:1}]});
  sheet.columns=[{header:'日期',width:19},{header:'RUB/CNY',width:20}];
  sheet.getRow(1).font={bold:true,color:{argb:'FF21599B'}};
  for(let t=Date.parse(period+(period.length===4?'-01-01':'-01'));;t+=86400000){
    const d=new Date(t).toISOString().slice(0,10);
    if(!d.startsWith(period)||d>data.today)break;
    const row=sheet.addRow([d,data.rates[d]??null]);
    row.getCell(2).numFmt='0.0000####';
  }
  download(new Blob([await book.xlsx.writeBuffer()],{type:mime}),'每日汇率-'+period+'.xlsx');
}

function parse(source:string){
  const doc=new DOMParser().parseFromString(source,'application/xml');
  if(doc.querySelector('parsererror,DOCTYPE')||doc.doctype)throw Error('Excel 文件格式异常');
  return doc;
}
const xml=(doc:Document)=>new XMLSerializer().serializeToString(doc);
function dayOf(raw:string,mac:boolean){
  if(/^\d{4,5}$/.test(raw))return new Date((Number(raw)-(mac?24107:25569))*86400000).toISOString().slice(0,10);
  const m=raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T00:00:00(?:\.0+)?Z?)?$/);
  if(!m)return '';
  const day=[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-');
  return Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day)?day:'';
}

// Patch only the two XML parts we own. Preserve pivots, styles, drawings,
// formula cells and all other worksheets from the user's actual master.
async function open(file:File){
  if(!/\.xlsx$/i.test(file.name))throw Error('请选择 .xlsx 文件');
  const zip=await JSZip.loadAsync(await file.arrayBuffer());
  async function read(path:string){
    const part=zip.file(path);
    if(!part)throw Error('母版缺少工作表或工作簿信息');
    return parse(await part.async('string'));
  }
  const book=await read('xl/workbook.xml'),rels=await read('xl/_rels/workbook.xml.rels');
  const mac=['1','true'].includes(book.querySelector('workbookPr')?.getAttribute('date1904')??'');
  const master=book.querySelector('sheet[name="相关参数"]');
  const sheet=master??book.querySelector('sheet[name="每日汇率"]');
  const id=sheet?.getAttribute('r:id');
  const target=Array.from(rels.querySelectorAll('Relationship')).find(r=>r.getAttribute('Id')===id)?.getAttribute('Target');
  if(!target)throw Error('找不到「相关参数」或「每日汇率」工作表');
  const path=target.startsWith('/')?target.slice(1):'xl/'+target;
  const doc=await read(path);
  const strings=zip.file('xl/sharedStrings.xml')?Array.from((await read('xl/sharedStrings.xml')).querySelectorAll('si'),s=>s.textContent):[];
  function value(c:Element|null){
    const raw=c?.querySelector('v')?.textContent??'';
    return (c?.getAttribute('t')==='s'?strings[Number(raw)]:c?.getAttribute('t')==='inlineStr'?c.textContent:raw)?.trim()??'';
  }
  const byDate=new Map<string,{cell:Element|null;date:Element;raw:string;ref:string}>();
  if(!master&&(value(doc.querySelector('c[r="A1"]'))!=='日期'||value(doc.querySelector('c[r="B1"]'))!=='RUB/CNY'))
    throw Error('请使用工作台导出的汇率表');
  for(const row of Array.from(doc.querySelectorAll('sheetData > row'))){
    const n=row.getAttribute('r');
    if(!n||n==='1')continue;
    const ref=(master?'J':'B')+n;
    const date=row.querySelector('c[r="'+(master?'I':'A')+n+'"]');
    const cell=row.querySelector('c[r="'+ref+'"]');
    const raw=value(cell),day=dayOf(value(date),mac);
    if(!date||!day){
      if(raw&&!cell?.querySelector('f'))throw Error('第 '+n+' 行日期无效');
      continue;
    }
    if(byDate.has(day))throw Error(day+' 日期重复');
    byDate.set(day,{cell,date,raw,ref});
  }
  if(!byDate.size)throw Error('没有可识别的汇率日期');
  return {zip,doc,book,master,byDate,path};
}

export async function changes(file:File,data:Fx){
  const {byDate}=await open(file);
  const edits=[];
  for(const [day,{raw,cell}] of byDate){
    if(!raw||cell?.querySelector('f'))continue;
    if(day>data.today)throw Error(day+' 晚于今天，请清空未来汇率');
    const rate=Number(raw);
    if(!Number.isFinite(rate)||rate<=0||rate>=1e6||Number(rate.toFixed(8))!==rate||!/^\d+(?:\.\d+)?(?:e-?\d+)?$/i.test(raw))
      throw Error(day+' 汇率无效，请填写正数，最多 8 位小数');
    if(rate!==data.rates[day])edits.push({day,rate:rate.toFixed(8)});
  }
  return edits;
}

export async function exportMaster(file:File,data:Fx){
  const {zip,doc,book,master,byDate,path}=await open(file);
  if(!master)throw Error('请选择含「相关参数」工作表的 Excel 母版');
  const missing=[];
  for(const d of data.manual){
    const row=byDate.get(d);
    if(!row){missing.push(d);continue}
    if(row.cell?.querySelector('f'))throw Error(d+' 汇率为公式，未覆盖。请先在 Excel 中核对');
    const cell=row.cell??doc.createElementNS(row.date.namespaceURI,'c');
    if(!row.cell)row.date.parentNode!.insertBefore(cell,row.date.nextSibling);
    cell.setAttribute('r',row.ref);cell.setAttribute('t','n');
    const v=doc.createElementNS(cell.namespaceURI,'v');
    v.textContent=String(data.rates[d]);cell.replaceChildren(v);
  }
  if(missing.length)throw Error('母版缺少 '+missing.length+' 个日期，请先补齐日期列，如 '+missing.slice(0,3).join('、'));
  let calc=book.querySelector('calcPr');
  if(!calc){
    calc=book.createElementNS(book.documentElement.namespaceURI,'calcPr');
    const tail=book.querySelector('oleSize,customWorkbookViews,pivotCaches,smartTagPr,smartTagTypes,webPublishing,fileRecoveryPr,webPublishObjects,extLst');
    book.documentElement.insertBefore(calc,tail?.parentElement===book.documentElement?tail:null);
  }
  calc.setAttribute('calcMode','auto');calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');
  zip.file(path,xml(doc));zip.file('xl/workbook.xml',xml(book));
  download(await zip.generateAsync({type:'blob',mimeType:mime,compression:'DEFLATE'}),'母版-汇率更新-'+data.today+'.xlsx');
}
