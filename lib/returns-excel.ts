import type {ReportRow} from './returns';
import {chineseStatus,returnType,returnReason,translateText,type Lexicon} from './returns-display.ts';
import ExcelJS from 'exceljs';

export async function returnsWorkbook(returns:ReportRow[],removals:ReportRow[],translations:Lexicon=new Map(),coverage='',
  skuCategory:(row:ReportRow)=>string=()=> '未分类') {
  const book=new ExcelJS.Workbook();
  book.description=coverage;
  for(const [name,rows] of [['退货列表',returns],['移出及处置明细',removals]] as const) {
    const sheet=book.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
    sheet.columns=[
      ['业务单号','number',23],['货号','offer',23],['Ozon SKU','sku',19],['商品数量','quantity',12],
      ['业务时间','time',28],['原始状态','original',32],['原始箱状态','boxStatus',23],['归类状态','category',15],
      ['箱号','box',22],['商品条码','barcode',22],['库存类型','stock',22],['运输方式','delivery',22],
      ['发放日期','given',22],['处置日期','disposal',22],['发货单号','posting',24],['具体退货原因','reason',36],
      ['所属店铺','storeName',22],['退货条形码','returnBarcode',25],['客户备注','customerNote',42],
      ['状态码','statusCode',24],['原始状态原文','sourceStatus',38],['原始箱状态原文','sourceBox',22],
      ['退货原因原文','sourceReason',36],['客户备注原文','sourceNote',42],['核实说明','review',30],['商品分类','skuCategory',22],
      ...(name==='退货列表'?[['退货类型','returnType',18],['退货类型原文','sourceType',25]]:[])
    ].map(([header,key,width])=>({header:String(header),key:String(key),width:Number(width)}));
    for(const k of ['number','offer','sku','box','barcode','returnBarcode','posting','statusCode'])sheet.getColumn(k).numFmt='@';
    for(const row of rows)sheet.addRow({...row,skuCategory:skuCategory(row),original:chineseStatus(row,translations),
      boxStatus:translateText(row.boxStatus,translations),stock:translateText(row.stock,translations),delivery:translateText(row.delivery,translations),
      returnType:returnType(row.returnType),sourceType:row.returnType,
      reason:returnReason(row.reason,translations),customerNote:translateText(row.customerNote,translations),
      box:row.box||'未提供',returnBarcode:row.returnBarcode||'未提供',sourceStatus:row.original,sourceBox:row.boxStatus,
      sourceReason:row.reason||row.rawReason,sourceNote:row.customerNote});
    sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:sheet.columnCount}};
    sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
    sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF205795'}};
  }
  return book.xlsx.writeBuffer();
}
