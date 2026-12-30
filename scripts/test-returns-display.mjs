import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {returnsWorkbook} from '../lib/returns-excel.ts';
import {decodeReportPage} from '../lib/returns.ts';
import {emptyFilters,emptyTags,reportFacets,returnFacets,returnReason,returnStatus,returnType} from '../lib/returns-display.ts';
import {reasonShares} from '../lib/reason-summary.ts';

test('returns translate by field, ignoring spacing, case and Russian ё',()=>{
  const types=[
    ['顾客退货','ClientReturn','CUSTOMERRETURN',' Возврат   покупателя ','Возврат клиента'],
    ['取消 / 拒收','Cancellation','Cancel','Отмена','Невыкуп','取消/拒收'],
    ['部分退货','PartialReturn','Частичный возврат'],['售后索赔','Claim','Претензия'],
    ['FBO 退货','FboReturn'],['FBS 退货','FbsReturn'],['未分类','Unknown','']
  ];
  const statuses=[
    ['已退至 Ozon 仓库','ReturnedToOzon','На складе Ozon'],['退回 Ozon 途中','MovingToOzon','В пути на склад Ozon'],
    ['卖家已收到','ReceivedBySeller','Получена','Получен'],['退回卖家中','ReturningToSellerByCourier','ReturningToSellerByPickUpPoint',' Привезет   КУРЬЕР '],
    ['等待发运','WaitingShipment','Ожидает отправки'],['运输中','OnTheWay','В пути'],['待领取','ReadyForPickup','Готова к выдаче'],
    ['已销毁','Utilized','Disposed','Утилизировано'],['处置中','Disposing','В процессе утилизации'],
    ['已批准','Approved'],['已拒绝','CrmRejected','Rejected'],['已送达','Delivered','Доставлен'],
    ['已送达 Ozon','DeliveredToOzon'],['已取消','Cancelled','Отменен'],['已完成','Completed','Завершено'],
    ['买家已取消','Отменена покупателем'],['Ozon 已驳回','Отклонена Ozon'],['在自提点','В пункте выдачи'],
    ['已赔付','Compensation','Компенсация']
  ];
  for(const [translate,groups] of [[returnType,types],[returnStatus,statuses]]){
    for(const [label,...variants] of groups)for(const raw of [label,...variants])assert.equal(translate(raw),label);
  }
  assert.equal(returnReason('Не  подошел размер'),'尺码不合适');
  assert.equal(returnReason('wrong size'),'尺码不合适');
  assert.equal(returnReason('Товар не работает/брак'),'商品故障或瑕疵');
  assert.equal(returnReason('Невыкуп'),'买家未取件');
  for(const raw of [null,undefined,'  '])assert.equal(returnReason(raw),'未提供');
  for(const translate of [returnType,returnStatus,returnReason])assert.equal(translate('Unmapped_X'),'Unmapped_X');
});

test('return details and filters keep specific display labels even with generic status codes',()=>{
  const {rows}=decodeReportPage('returns',{has_next:false,returns:[
    {visual:{status:{sys_name:'Cancelled',display_name:'Отменена покупателем'}}},
    {visual:{status:{sys_name:'CrmRejected',display_name:' Отклонена  OZON '}}},
    {visual:{status:{sys_name:'ReadyForPickup',display_name:'В пункте выдачи'}}},
    {visual:{status:{sys_name:'Cancelled',display_name:'Отменена'}}}
  ]});
  const run=status=>reportFacets(rows,{...emptyFilters,status},false,new Map());
  assert.deepEqual(run('').rows.map(r=>r.status),['买家已取消','Ozon 已驳回','在自提点','已取消']);
  assert.deepEqual(run('买家已取消').rows.map(r=>r.row),[rows[0]]);
  assert.deepEqual(run('已取消').rows.map(r=>r.row),[rows[3]]);
});

test('facets count records with only the other two conditions applied and drop incompatible choices',()=>{
  const records=[
    {type:'A',status:'open',reason:'X'}, {type:'A',status:'open',reason:'X'},
    {type:'A',status:'open',reason:'Y'}, {type:'B',status:'open',reason:'X'},
    {type:'A',status:'closed',reason:'X'}
  ];
  const chosen=records[0];
  const {rows,breakdown,choices}=returnFacets(records,chosen);
  assert.equal(rows.length,2);
  assert.equal(breakdown.length,3);
  assert.deepEqual(Object.fromEntries(choices.type),{A:2,B:1});
  assert.deepEqual(Object.fromEntries(choices.status),{open:2,closed:1});
  assert.deepEqual(Object.fromEntries(choices.reason),{X:2,Y:1});
  const switched=returnFacets(records,{type:'B',status:'closed',reason:'Y'},'reason');
  assert.deepEqual(switched.selected,{...emptyTags,reason:'Y'});
  assert.deepEqual(switched.rows,[records[2]]);
  assert.deepEqual(returnFacets([records[3]],chosen).selected,{...chosen,type:''});
  assert.deepEqual(returnFacets([],chosen).selected,emptyTags);
});

test('the tools view retains original labels, groups synonyms, and scopes both search and counts',()=>{
  const {rows}=decodeReportPage('returns',{has_next:false,returns:[
    {type:'ClientReturn',visual:{status:{sys_name:'ReadyForPickup',display_name:'Готов к выдаче'}},
      product:{quantity:4},return_reason_name:'Не подошёл размер',logistic:{barcode:'box-A'}},
    {return_type:'Возврат покупателя',visual:{status:{display_name:'Готова к выдаче'}},
      product:{quantity:1},return_reason_name:'Wrong size'},
    {type:'Cancel',return_reason_name:'Unclaimed'}
  ]});
  assert.equal(rows[0].returnType,'ClientReturn');
  assert.equal(rows[1].returnType,'Возврат покупателя');
  assert.equal(rows[0].original,'ReadyForPickup / Готов к выдаче');
  const run=filters=>reportFacets(rows,{...emptyFilters,...filters},false,new Map());
  assert.deepEqual(run({status:'待领取'}).choices.type,[['顾客退货',2]]);
  assert.deepEqual(run({type:'顾客退货'}).choices.reason,[['尺码不合适',2]]);
  for(const search of ['не подошел','ReadyForPickup','ClientReturn']){
    assert.deepEqual(run({search}).rows.map(v=>v.row),[rows[0]]);
  }
  assert.equal(run({search:'顾客退货'}).rows.length,2);
  assert.deepEqual(run({barcode:'box-a',reason:'买家未取件'}).choices.reason,[['尺码不合适',1]]);
  const removed=reportFacets([{...rows[2],original:'Completed'}],
    {...emptyFilters,reason:'尺码不合适',status:'待领取'},true,new Map());
  assert.equal(removed.rows.length,1);
  assert.equal(removed.rows[0].status,'已完成');
});

test('reason shares distinguish pieces and rows, including missing quantities and very small shares',()=>{
  const labels=['A','B','B','C'];
  const pieces=reasonShares(labels,[10000,1,2,null]);
  assert.equal(pieces.total,10003);
  assert.equal(pieces.items[0].label,'A');
  assert.equal(pieces.items[1].count,3);
  assert.ok(pieces.items[1].share<.001);
  const records=reasonShares(labels);
  assert.equal(records.total,4);
  assert.equal(records.items[0].label,'B');
  assert.equal(records.items[0].share,.5);
  assert.deepEqual(reasonShares(labels,[null,-1,0,1.5]),{total:0,items:[]});
});

test('the tools export keeps the translated fields and original text side by side in the same sheet',async()=>{
  const {rows}=decodeReportPage('returns',{has_next:false,returns:[
    {return_type:'ClientReturn',visual:{status:{sys_name:'Completed'}},return_reason_name:'Wrong size'}
  ]});
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(await returnsWorkbook(rows,[]));
  const sheet=book.getWorksheet('退货列表');
  const value=label=>sheet.getRow(2).getCell(sheet.getRow(1).values.indexOf(label)).value;
  assert.equal(value('退货类型'),'顾客退货');
  assert.equal(value('退货类型原文'),'ClientReturn');
  assert.equal(value('原始状态'),'已完成');
  assert.equal(value('原始状态原文'),'Completed');
  assert.equal(value('具体退货原因'),'尺码不合适');
  assert.equal(value('退货原因原文'),'Wrong size');
  assert.equal(book.worksheets[1].getRow(1).values.includes('退货类型'),false);
});
