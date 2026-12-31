import {columns,type Fact,type SheetRow,type RecordRow,type Tab} from './lite-master.ts';
import type {PendingFee} from './fee-review';
import type {Worksheet,Workbook} from 'exceljs';

export function readLiteSheet(sheet:Worksheet,tab:Tab){
 const headers=columns[tab],rows:SheetRow[]=[];
 // The formatted templates start at B8. Plain workbench exports start at A1.
 const byName=(h:unknown)=>tab==='产品参数'&&h==='店铺名称';
 const first=sheet.getCell('B8').value;
 const offset=first===headers[0]||byName(first)?1:0,header=offset?8:1;
 const caption=sheet.getRow(header);
 const named=byName(caption.getCell(offset+1).value);
 const legacy=tab==='产品参数'&&!named&&offset===1&&caption.getCell(18).value==='原店名';
 if(!headers.every((s,i)=>(i===0&&named)||caption.getCell(offset+i+1).value===s))
  throw Error(tab+' 表头不匹配，请使用原始模板或工作台导出的明细');
 if(sheet.rowCount>50008||sheet.columnCount>50)throw Error('工作表过大，请分批上传');
 sheet.eachRow((row,line)=>{
  if(line<=header)return;
  const cells=headers.map((_,i)=>{
   const v=row.getCell(i+1+offset).value;
   if(v==null||v==='')return null;
   if(v instanceof Date&&['业务日期','生效日期'].includes(headers[i]))return v.toISOString().slice(0,10);
   if(typeof v==='number'&&tab==='费用映射'&&i===0&&Number.isSafeInteger(v))return String(v);
   if(typeof v==='string'||typeof v==='number')return v;
   throw Error(tab+' 第 '+line+' 行含公式或不支持的格式，请将输入列粘贴为值');
  });
  if(cells.every(c=>c===null))return;
  if(tab==='数据修正'&&cells.slice(8).every(c=>c===null))return;
  if(named||legacy){
   const name=named?cells[0]:row.getCell(18).value;
   if(name!=null&&typeof name!=='string')throw Error('产品参数 第 '+line+' 行，店铺名称须为文本');
   if(named)cells[0]=null;
   if(named||name||!cells[0]){
    rows.push({tab,line,cells,storeName:name??''});
    return;
   }
  }
  rows.push({tab,line,cells});
 });
 return rows;
}
export function readLiteBook(book:Workbook,tab:Tab){
 const sheet=book.getWorksheet(tab);
 if(!sheet)throw Error('未找到工作表「'+tab+'」');
 const rows=readLiteSheet(sheet,tab);
 if(!rows.length)throw Error(tab==='数据修正'?'未填写操作或修正内容':'当前工作表没有输入记录');
 return rows;
}
// ExcelJS only recognizes unprefixed SpreadsheetML. Normalize XML element
// names in the transient import buffer, preserving cell contents and source.
export async function excelInput(bytes:ArrayBuffer){
 const Zip=(await import('jszip')).default;
 const zip=await Zip.loadAsync(bytes);
 const main=await zip.file('xl/workbook.xml')?.async('string');
 if(!main?.includes('<x:workbook '))return bytes;
 for(const part of zip.file(/^xl\/(?:workbook|styles|sharedStrings|worksheets\/sheet\d+|tables\/table\d+)\.xml$/)){
  const xml=await part.async('string');
  if(!xml.includes('xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'))continue;
  zip.file(part.name,xml.replace(/<(\/?)x:/g,'<$1').replace('xmlns:x=','xmlns='));
 }
 for(const rel of zip.file(/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/)){
  zip.file(rel.name,(await rel.async('string')).replaceAll('Target="/xl/tables/','Target="../tables/'));
 }
 return zip.generateAsync({type:'arraybuffer'});
}

export function readMasterBook(book:Workbook){
 return [...readLiteBook(book,'产品参数'),...readLiteBook(book,'费用映射')];
}
export async function importLite(file:File,tab:Tab|'整本母版'){
 if(!/\.xlsx$/i.test(file.name)||file.size>8*1024*1024)throw Error('请选择不超过 8 MB 的 xlsx 文件');
 const {workbook}=await import('./workbook');
 const book=await workbook();await book.xlsx.load(await excelInput(await file.arrayBuffer()));
 return tab==='整本母版'?readMasterBook(book):readLiteBook(book,tab);
}
export async function exportLite(records:RecordRow[],facts?:Fact[]){
 const {workbook,addSheet,downloadBook}=await import('./workbook');
 const book=await workbook();
 const tabs:Tab[]=facts?['数据修正']:['产品参数','费用映射'];
 for(const tab of tabs){
  const rows=facts?facts.filter(r=>!r.locked).map(r=>r.cells):records.filter(r=>r.tab===tab).map(r=>r.cells);
  const sheet=addSheet(book,tab,columns[tab],rows);
  for(const i of tab==='数据修正'?[1,3,4,6]:tab==='产品参数'?[1,2,4]:[1])sheet.getColumn(i).numFmt='@';
  if(facts)for(let i=2;i<=rows.length+1;i++)sheet.getCell(i,9).dataValidation={type:'list',allowBlank:true,formulae:['"修正,恢复"']};
 }
 await downloadBook(book,facts?'OZON_数据修正':'OZON_精简母版');
}

export async function exportPending(items:PendingFee[],stores:{id:string;name:string}[]){
 const {workbook,addSheet,downloadBook}=await import('./workbook');
 const book=await workbook();
 const summary=addSheet(book,'费用待确认',['费用代码','俄文原名','流水名称','待确认原因','明细行数','原净额 RUB','生效净额 RUB','最早日期','最晚日期'],
  items.map(g=>[g.code,g.name,g.label,g.reason,g.items.length,g.original/100,g.effective/100,g.first,g.last]));
 const detail=addSheet(book,'待确认明细',['店铺ID','店铺','日期','流水编号','Ozon SKU','费用代码','俄文原名','原值 RUB','生效值 RUB','待确认原因'],
  items.flatMap(g=>g.items.map(f=>{
   const [shop,date,id,sku,,,amount,value]=f.cells;
   return [shop,stores.find(s=>s.id===shop)?.name??shop,date,id,sku,g.code,g.name,amount,value,g.reason];
  })));
 summary.getColumn(2).width=68;detail.getColumn(7).width=68;
 for(const sheet of [summary,detail]){
  sheet.eachRow((row,i)=>{if(i>1)row.height=46});
  const names=sheet.getColumn(sheet===summary?2:7);
  names.alignment={vertical:'middle',wrapText:true};
 }
 await downloadBook(book,'OZON_费用待确认');
}
