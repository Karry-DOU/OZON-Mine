import test from 'node:test';
import assert from 'node:assert/strict';
import Excel from 'exceljs';
import Zip from 'jszip';
import {columns,plan,projectDays,validateRow} from '../lib/lite-master.ts';
import {excelInput,readLiteBook,readMasterBook} from '../lib/lite-files.ts';
import {matchShops} from '../lib/lite-shops.ts';
import {pendingFees} from '../lib/fee-review.ts';
import {accrualNames} from '../lib/fee-rules.ts';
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

test('Full workbook requires both tabs and preserves corrections even with no changed rows',()=>{
 const book=new Excel.Workbook(),p=book.addWorksheet('产品参数');
 p.addRow(columns.产品参数);p.addRow(product(day,9).cells);
 assert.throws(()=>readMasterBook(book),/费用映射/);
 const f=book.addWorksheet('费用映射');f.addRow(columns.费用映射);
 assert.throws(()=>readMasterBook(book),/没有输入/);
 f.addRow(fee.cells);book.addWorksheet('说明').addRow(['ignore']);
 const input=readMasterBook(book);
 const replace=(rows,prior)=>plan(rows,prior,[],stores,day,day,'owner',day,true);
 assert.throws(()=>replace([fee],initial),/两表/);
 assert.throws(()=>replace([...input,fix(price,0)],initial),/两表/);
 assert.throws(()=>replace([...input,fee],initial),/重复/);
 const before=apply([fix(price,0)]);
 const result=replace(input,before);
 assert.equal(result.retired.length,2);
 assert.equal(result.records.length,3);
 assert.equal(projectDays([sample()],result.records).totals.sales,0);
 assert.equal(replace(input,result.records).changes.length,0);
});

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

const rule=(code,name,sub,date=null,owner='按流水')=>({tab:'费用映射',line:7,cells:[code,'项目','平台费用',sub,owner,date,name]});
test('Code first, exact original second, review only the remainder without changing corrections',()=>{
 const raw=sample();
 raw.feeNames={'69':'Тест А','46':'Тест Б'};
 const records=apply([rule('69','Тест Б','代码规则'),rule(null,'Тест А','原名规则')]);
 const exact=projectDays([raw],records);
 assert.equal(exact.facts[2].via,'费用代码');
 assert.equal(exact.facts[3].via,'俄文原名');
 assert.equal(exact.facts[3].cells[5],'46');
 assert.equal(exact.totals.byCode,1);
 assert.equal(exact.totals.byName,1);
 assert.equal(exact.totals.unmatched,0);
 assert.equal(exact.expenses[0].lines,2);
 const fixed=apply([fix(exact.facts[3],-0.45)],records,[raw]);
 const revised=projectDays([raw],fixed);
 assert.equal(revised.totals.fees,-30.45);
 raw.feeNames['46']='Тест Б ';
 const missing=projectDays([raw,sample('b')],fixed);
 assert.equal(missing.totals.unmatched,2);
 const queue=pendingFees(missing.facts,'a','Тест');
 assert.equal(queue.length,1);
 assert.equal(queue[0].effective,-45);
 assert.equal(queue[0].original,-1200);
 assert.equal(queue[0].name,'Тест Б ');
 assert.equal(queue[0].code,'46');
 assert.equal(pendingFees(missing.facts,'b')[0].reason,'未取得俄文原名');
 const saved=apply([rule(null,'Тест Б ','新规则')],fixed,[raw]);
 const result=projectDays([raw],saved);
 assert.equal(pendingFees(result.facts).length,0);
 assert.equal(result.totals.fees,-30.45);
 assert.equal(result.facts[3].cells[5],'46');
});
test('No trimming, case folding, е/ё substitution, punctuation folding or name-based amount edits',()=>{
 const raw=sample();
 delete raw.feeCodes;
 const name='Приём  А-Б';
 const rules=apply([rule(null,name,'测试'),rule(null,'Другое','其他')]);
 assert.throws(()=>apply([rule(null,null,'无效')]),/至少/);
 assert.throws(()=>apply([rule(null,'中文名称','无效')]),/至少/);
 assert.throws(()=>apply([rule(null,name,'重复'),rule(null,name,'重复')]),/重复/);
 for(const n of [name,name+' ','приём  А-Б','Прием  А-Б','Приём А-Б','Приём  А–Б']){
  raw.feeOriginals={0:n};
  const fact=projectDays([raw],rules).facts[2];
  assert.equal(fact.via,n===name?'俄文原名':'未匹配');
  assert.equal(fact.locked,true);
 }
 const split=sample();split.finance[0][5]='未拆分流水 · 待核实';
 const report=projectDays([split],rules);
 assert.equal(report.totals.unresolved,1);
 assert.equal(report.totals.unmatched,1);
 assert.equal(pendingFees(report.facts).length,1);
});
test('Select the active version, retire old aliases, require confirmation for shared originals',()=>{
 const raw=sample();raw.feeNames={'46':'Название'};
 const future='2026-12-20';
 const records=apply([rule('90','Название','旧'),rule('90','Новое','新',future),rule('91','Название','同名')]);
 assert.equal(projectDays([raw],records).facts[3].via,'原名冲突');
 const next=projectDays([{...raw,day:future}],records);
 assert.equal(next.expenses[1].sub,'同名');
 const resolved=apply([rule(null,'Название','确认',day)],records);
 assert.equal(projectDays([raw],resolved).expenses[1].sub,'确认');
 const newer=apply([rule('46','Разное','最终',future)],resolved);
 const mixed=projectDays([raw,{...raw,day:future}],newer);
 assert.deepEqual(mixed.expenses.map(x=>x.sub),['成交','确认','最终']);
});
test('Read Russian originals from inline charges and conflict-free type descriptions',()=>{
 const fee={amount:'-7',currency:'RUB'};
 const entry=decodeAccrual({accrual_id:42,total_amount:fee,non_item_fee:{description:' Услуга ',accrued:fee}},day);
 assert.equal(entry.charges[0].originalName,' Услуга ');
 assert.equal(entry.charges[0].code,undefined);
 const names=accrualNames({accrual_types:[{id:1,description:'Услуга',name:'Service'},{id:2,name:'Сбор'},
  {id:3,name:'English'},{id:4,description:'А'},{id:4,description:'Б'},{id:4,description:'А'}]});
 assert.deepEqual(names,{1:'Услуга',2:'Сбор'});
 assert.deepEqual(accrualNames(null),{});
});
test('Import original-only rows from Excel, keeping deferred allocation and independent keys',async()=>{
 const book=new Excel.Workbook(),sheet=book.addWorksheet('费用映射');
 sheet.getRow(8).values=[null,...columns.费用映射];
 sheet.getRow(9).values=[null,...rule(null,'Товар ','测试-平摊',null,null).cells];
 sheet.getRow(10).values=[null,...rule(null,'Товар','测试-超时另计',null,null).cells];
 const saved=new Excel.Workbook();await saved.xlsx.load(await book.xlsx.writeBuffer());
 const imported=apply(readLiteBook(saved,'费用映射'),[]);
 assert.equal(imported.length,2);
 const raw=sample();raw.feeNames={69:'Товар ',46:'Товар'};
 const result=projectDays([raw],imported);
 assert.deepEqual(result.expenses.map(e=>[e.sub,e.shopAmount]),[['测试-平摊',0],['测试-超时另计',-12]]);
 assert.equal(result.totals.unmatched,0);
 assert.throws(()=>apply([rule(null,'Товар','其他',null,null)]),/归属方式/);
});

test('Match only unique bound stores, preserve IDs and isolate unresolved product rows',()=>{
 const shops=[{id:'s1',name:'Alpha One',bound:true},{id:'s2',name:'Beta',bound:false}];
 const source=product(day,1),row={...source,storeName:'  Ａlpha ONE ',cells:[null,...source.cells.slice(1)]};
 const result=matchShops([row,fee],shops);
 assert.deepEqual(result.issues,[]);
 assert.equal(result.rows[0].cells[0],'s1');
 assert.equal(result.rows[1],fee);
 assert.equal(row.cells[0],null);
 assert.deepEqual(matchShops([source],shops).rows,[source]);
 const issues=matchShops(['Beta','Alpha One Extra','','Alpha  One'].map((storeName,i)=>({...row,storeName,line:9+i})),shops).issues;
 assert.deepEqual(issues.map(i=>i.line),[9,10,11,12]);
 assert.match(matchShops([row],[...shops,{id:'s3',name:'alpha one',bound:true}]).issues[0].reason,/同名/);
 assert.match(matchShops(result.rows,[{id:'new',name:'Alpha One',bound:true}]).issues[0].reason,/不一致/);
});
test('Store names in new and legacy Excel plus original ID exports preserve stable product keys',()=>{
 const shops=[{id:'a',name:'Example',bound:true}];
 for(const layout of ['name','plain','legacy','conflict','id']){
  const book=new Excel.Workbook(),sheet=book.addWorksheet('产品参数');
  const headers=[...columns.产品参数],cells=[...product(day,5).cells];
  const plain=layout==='plain',named=plain||layout==='name';
  if(named){headers[0]='店铺名称';cells[0]='Example'}
  if(layout==='legacy'||layout==='conflict'){
   headers.push('单件合计 CNY','原店名');cells.push({formula:'SUM(J9:L9)'},'Example');
   cells[0]=layout==='legacy'?null:'another';
  }
  sheet.getRow(plain?1:8).values=plain?headers:[null,...headers];
  sheet.getRow(plain?2:9).values=plain?cells:[null,...cells];
  const parsed=readLiteBook(book,'产品参数');
  const result=matchShops(parsed,shops);
  if(layout==='conflict'){assert.equal(result.issues.length,1);continue}
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(validateRow(result.rows[0],stores),product(day,5).cells);
  if(named){sheet.getRow(plain?2:9).getCell(plain?1:2).value={formula:'1+1'};assert.throws(()=>readLiteBook(book,'产品参数'),/公式/)}
 }
});
