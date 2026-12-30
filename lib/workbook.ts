import {importColumns,parseCsv} from './operations.ts';
import {matrixRows,type MatrixContext} from './inbound-matrix.ts';
export async function workbook(){const excel=await import('exceljs');return new excel.default.Workbook();}
export function addSheet(book:import('exceljs').Workbook,name:string,headers:string[],rows:unknown[][]){
  const sheet=book.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
  sheet.columns=headers.map(header=>({header,width:header==='备注'||header==='商品名称'?40:header==='货号'||header==='集群'?28:20}));
  sheet.addRows(rows);
  sheet.getRow(1).height=30;
  sheet.getRow(1).eachCell(c=>{c.font={bold:true,color:{argb:'FFFFFFFF'},size:12};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF2563EB'}};});
  sheet.eachRow((row,i)=>{if(i>1){row.height=26;row.eachCell(c=>{c.font={size:12};if(typeof c.value==='string')c.numFmt='@';});}});
  sheet.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,rows.length+1),column:headers.length}};
  return sheet;
}
export async function downloadBook(book:import('exceljs').Workbook,name:string){
  const bytes=await book.xlsx.writeBuffer();const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a=document.createElement('a');a.href=url;a.download=name+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
export async function readImport(file:File,context?:MatrixContext):Promise<unknown[][]>{
  if(file.size>2*1024*1024)throw new Error('文件不能超过 2 MB，每次最多 200 行');
  let rows:unknown[][];
  if(/\.csv$/i.test(file.name))rows=parseCsv(await file.text());
  else if(/\.xlsx$/i.test(file.name)){
    const book=await workbook();await book.xlsx.load(await file.arrayBuffer());
    const sheet=book.worksheets[0];if(!sheet)throw new Error('工作簿没有数据表');
    if(sheet.getCell('A1').value==='备注')return matrixRows(sheet,context);
    if(sheet.rowCount>201||sheet.columnCount>8)throw new Error('请使用 8 列导入模板，每次最多 200 行');
    rows=[];sheet.eachRow({includeEmpty:true},(row,index)=>{
      const cells=Array.from({length:8},(_,i)=>{
        const v=row.getCell(i+1).value;
        if(v==null)return '';
        if(v instanceof Date&&i===5)return v.toISOString().slice(0,10);
        if(typeof v==='string'||typeof v==='number'){
          if(index>1&&i===2&&typeof v!=='string')throw new Error(`第 ${index} 行货号必须为文本，避免丢失前导零`);
          return v;
        }
        throw new Error(`第 ${index} 行含公式或不支持的单元格，请粘贴为纯文本或数值`);
      });rows.push(cells);
    });
  }else throw new Error('请选择 .xlsx 或 UTF-8 .csv 文件');
  while(rows.length>1&&rows[rows.length-1].every(c=>c===''))rows.pop();
  if(JSON.stringify(rows[0])!==JSON.stringify(importColumns))throw new Error('表头不匹配，请下载并使用最新模板（不调整列顺序）');
  if(rows.length<2||rows.length>201)throw new Error('请填写 1–200 行数据');
  return rows.slice(1);
}
