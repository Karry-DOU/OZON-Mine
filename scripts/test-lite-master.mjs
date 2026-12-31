import test from 'node:test';
import assert from 'node:assert/strict';
import Excel from 'exceljs';
import Zip from 'jszip';
import {columns,plan,projectDays,validateRow} from '../lib/lite-master.ts';
import {excelInput,readLiteBook} from '../lib/lite-files.ts';
import {decodeAccrual} from '../lib/finance-accrual.ts';

const day='2026-12-01',stores=new Set(['a','b']);
function sample(storeId='a',price='123.4567'){
 return {kind:'seller',storeId,day,shop:storeId,prices:[price],feeCodes:['69','46',''],
  orderLines:[[day,storeId,'0042','old','order','posting','ok',2,Math.round(Number(price)*200)/100,1]],
  finance:[[day,storeId,'0042','','posting','销售佣金',-30,-30,'AO','s1'],
    [day,storeId,'','','','仓储费',-12,-12,'AO','s2'],
    [day,storeId,'0042','','posting','销售入账',100,100,'AO','s1']],
  returns:[[day,storeId,'0042','old','顾客退货','posting','barcode',1,'state','reason',null,'return',1]]};
}
function product(date,purchase){
 return {tab:'产品参数',line:9,cells:['a','0042',date,'toy','玩具','玩具','益智',null,purchase,0,2,null,null,null,null]};
}
const fee={tab:'费用映射',line:9,cells:['69','佣金','平台费用','成交','按流水',null,null]};
const initial=plan([product('2026-11-01',8),product('2027-01-01',11),fee],[],[],stores,day,day,'owner',day).records;
const fix=(f,v)=>({tab:'数据修正',line:9,cells:[...f.cells.slice(0,8),v==null?'恢复':'修正',v,'人工核对']});
const apply=(rows,records=initial,data=[sample()])=>plan(rows,records,projectDays(data,records).facts,stores,day,day,'owner',day).records;
const [price,qty,commission,storage,ret]=projectDays([sample()],initial).facts;

test('Date-specific CNY costs, signed fees, SKU isolation and raw amounts',()=>{
 const raw=sample(),copy=structuredClone(raw);
 const edits=apply([fix(qty,3),fix(commission,-25),fix(ret,0)]);
 const report=projectDays([raw,sample('b')],edits);
 assert.deepEqual(raw,copy);
 assert.equal(report.days[0].orderLines[0][8],370.37);
 assert.equal(report.days[1].orderLines[0][8],246.91);
 assert.equal(report.days[0].finance[0][6],-30);
 assert.equal(report.days[0].finance[0][7],-25);
 assert.match(report.days[0].finance[0][5],/平台费用/);
 assert.equal(report.days[0].finance[2][7],100);
 assert.equal(report.totals.fees,-79);
 assert.equal(report.products[0].sales,370.37);
 assert.equal(report.products[0].category,'玩具');
 assert.equal(report.expenses[0].original,-30);
 assert.equal(report.expenses[0].effective,-25);
 assert.equal(report.expenses[1].shopAmount,-12);
 assert.equal(report.totals.unassigned,-24);
 assert.equal(report.totals.missing,1);
 assert.equal(report.totals.costCny,30);
 assert.equal(report.totals.returned,1);
 assert.equal(projectDays([{...raw,day:'2027-01-01'}],initial).totals.costCny,26);
 assert.equal(projectDays([raw],apply([product(day,null)])).totals.missing,1);
 assert.equal(storage.cells[3],null);
});

test('Resync keeps override, highlights divergent source, supports reconfirmation and restores live price',()=>{
 const edit=apply([fix(price,99)]);
 for(const [p,s] of [['99','平台已一致'],['123.4567','已修正'],['110','平台变更']]){
  const report=projectDays([sample('a',p)],edit);
  assert.equal(report.facts[0].state,s);
  assert.equal(report.totals.sales,198);
 }
 const newer=[sample('a','110')];
 const changed=projectDays(newer,edit).facts[0];
 const confirmed=apply([fix(changed,99)],edit,newer);
 assert.equal(projectDays(newer,confirmed).facts[0].state,'已修正');
 assert.equal(projectDays(newer,apply([fix(changed,null)],confirmed,newer)).totals.sales,220);
 const missing=projectDays([],edit);
 assert.equal(missing.facts[0].state,'未找到原记录');
 assert.equal(missing.totals.sales,0);
});
test('Reject stale, duplicate, incomplete and ambiguous requests before writing',()=>{
 assert.throws(()=>apply([fix(price,5),fix(price,8)]),/重复/);
 assert.throws(()=>apply([fix(price,1)],initial,[sample('a','200')]),/已变更/);
 assert.throws(()=>apply([fix(qty,1.1)]),/件数/);
 assert.throws(()=>apply([fix(qty,null)]),/没有待恢复/);
 assert.throws(()=>apply([fix(price,-1)]),/金额/);
 assert.throws(()=>apply([product('2026-02-30',10)]),/日期/);
 assert.throws(()=>apply([product(day,-1)]),/非负数/);
 const raw=sample();raw.orderLines.push([...raw.orderLines[0]]);raw.prices.push('123.4567');
 assert.throws(()=>apply([fix(price,1)],initial,[raw]),/唯一/);
 const old=sample();delete old.prices;delete old.feeCodes;
 assert.equal(projectDays([old],initial).facts[0].locked,true);
 assert.equal(projectDays([old],initial).facts[2].locked,true);
 assert.equal(projectDays([old],initial).totals.sales,246.91);
});
test('Fee decoder preserves original codes, including unclassified items',()=>{
 const accrued={amount:'-7',currency:'RUB'};
 const e=decodeAccrual({accrual_id:'111',total_amount:accrued,non_item_fee:{type_id:9876,accrued}},day);
 assert.equal(e.charges[0].code,'9876');
});
test('Accept both Excel exports and prefixed SpreadsheetML, skip untouched corrections',async()=>{
 const book=new Excel.Workbook();
 const sheet=book.addWorksheet('数据修正');
 sheet.addRow(columns.数据修正);sheet.addRow(qty.cells);sheet.addRow(fix(price,0).cells);
 const productSheet=book.addWorksheet('产品参数');
 productSheet.getRow(8).values=[null,...columns.产品参数,'单件合计 CNY'];
 productSheet.getRow(9).values=[null,...product(day,2).cells,{formula:'SUM(J9:L9)'}];
 const bytes=await book.xlsx.writeBuffer();
 const zip=await Zip.loadAsync(bytes);
 const main=zip.file('xl/workbook.xml');
 const xml=await main.async('string');
 zip.file(main.name,xml.replace('<workbook xmlns=','<x:workbook xmlns:x=').replace('</workbook>','</x:workbook>'));
 for(const input of [bytes,await zip.generateAsync({type:'arraybuffer'})]){
  const out=new Excel.Workbook();await out.xlsx.load(await excelInput(input));
  const rows=readLiteBook(out,'数据修正');assert.equal(rows.length,1);
  assert.equal(validateRow(rows[0],stores)[9],0);
  assert.equal(validateRow(readLiteBook(out,'产品参数')[0],stores)[1],'0042');
 }
});
