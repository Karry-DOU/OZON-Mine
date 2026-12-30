import {workbook,addSheet,downloadBook} from './workbook.ts';
import {feeHeaders,feeImportRows,type FeeItem} from './profit.ts';
import {parseCsv} from './operations.ts';

export async function downloadFeeTemplate(store:string,items:FeeItem[]){
  const book=await workbook();
  const sheet=addSheet(book,'单件费用',feeHeaders,items.filter(p=>p.promoCurrency).map(p=>[store,p.offer,p.promoCurrency]));
  sheet.getColumn(2).numFmt='@';
  addSheet(book,'填写说明',['字段','填写方式'],[
    ['店铺ID、货号、币种','保留首张表的文本标识，只填写要修改的费用。'],
    ['单件费用','使用本行币种，可为 0。空白保留原值；如需恢复接口值，可在网页卡片中清空手填值。'],
    ['平台佣金率（%）','填写 15 表示 15%，使用普通数字格式。'],
    ['导入','每次最多更新 1000 个货号。支持 .xlsx 或 UTF-8 .csv。']
  ]);
  await downloadBook(book,'单件费用-'+store);
}
export async function readFeeFile(file:File,store:string){
  if(file.size>5*1024*1024)throw new Error('文件超过 5 MB，请分批导入');
  let rows:unknown[][];
  if(/\.csv$/i.test(file.name))rows=parseCsv(await file.text());
  else if(/\.xlsx$/i.test(file.name)){
    const book=await workbook();await book.xlsx.load(await file.arrayBuffer());
    const sheet=book.worksheets[0];
    if(!sheet||![feeHeaders.length,feeHeaders.length-1].includes(sheet.columnCount))throw new Error('首张工作表列数与模板不符');
    rows=[];
    sheet.eachRow({includeEmpty:false},(row,n)=>{
      const cells=feeHeaders.slice(0,sheet.columnCount).map((_,i)=>{
        const cell=row.getCell(i+1),v=cell.value;
        if(v==null)return '';
        if(typeof v!=='number'&&typeof v!=='string')throw new Error('第 '+n+' 行含公式或非数值，请粘贴为值');
        if(typeof v==='number'&&cell.numFmt?.includes('%'))throw new Error('第 '+n+' 行请使用普通数字，15 表示 15%');
        return v;
      });
      rows.push(cells);
    });
  }else throw new Error('请选择 .xlsx 或 UTF-8 .csv 文件');
  return feeImportRows(rows,store);
}
