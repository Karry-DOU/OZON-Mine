import assert from 'node:assert/strict';
import {forecastIssue,forecastSources,projectInventory} from '../lib/replenishment.ts';
import {reminderQueue} from '../lib/operations.ts';
import {ledgerWorkbook} from '../app/ledger-excel.ts';
import {workbook} from '../lib/workbook.ts';

const sources={inventory:true,stale:false,recent:true,comparison:false};
const rule={lead:14,safety:7,target:35,includeTransit:false};
assert.deepEqual(forecastSources('recent'),{recent:true,comparison:false});
assert.equal(forecastIssue('recent',sources),'');
assert.equal(forecastIssue('comparison',{...sources,recent:false,comparison:true}),'');
assert.ok(forecastIssue('max',sources));
assert.ok(forecastIssue('comparison',sources));
assert.ok(forecastIssue('recent',{...sources,recent:false}));
assert.ok(forecastIssue('recent',{...sources,inventory:false}));
assert.ok(forecastIssue('recent',{...sources,stale:true}));
const risk=projectInventory(1,2,rule,[],!forecastIssue('recent',sources));
assert.equal(reminderQueue(risk),'pending');
assert.equal(reminderQueue({...risk,plannedInbound:3}),'arranged');
assert.equal(projectInventory(null,2,rule,[],true).status,'unknown');
assert.equal(projectInventory(0,2,rule,[],false).status,'unknown');
assert.equal(reminderQueue(projectInventory(5,0,rule,[],true)),null);

const data={reportVersion:7,periods:[
  {start:'2026-11-02',end:'2026-11-08',sales:123.45,orderLines:[['2026-11-07','Demo','00012','=1+2','0001']]},
  {start:'2026-11-09',end:'2026-11-15',sales:0,skuRows:[['Demo',123,'货号',1]],finance:[['2026-11-11','Demo','222',{formula:'1+2'}]]},
],unresolved:[['Demo','001','002','未知','待核对']]};
await assert.rejects(ledgerWorkbook(data,{ver:6}));
await assert.rejects(ledgerWorkbook({...data,periods:[]},{ver:7}));
const blob=await ledgerWorkbook(data,{ver:7,rates:{'2026-11-07':11.2}});
const book=await workbook();
await book.xlsx.load(await blob.arrayBuffer());
assert.equal(book.getWorksheet('周汇总 RUB').rowCount,3);
assert.equal(book.getWorksheet('周汇总 RUB').getCell('G3').value,0);
assert.equal(book.getWorksheet('订单明细').getCell('E2').value,'00012');
assert.equal(book.getWorksheet('订单明细').getCell('F2').value,'=1+2');
assert.equal(book.getWorksheet('SKU 毛利').getCell('D2').value,'123');
assert.equal(book.getWorksheet('结算明细').getCell('F2').value,null);
assert.equal(book.getWorksheet('未分配退货').rowCount,2);
assert.equal(book.getWorksheet('每日汇率').getCell('B2').value,11.2);
console.log('Forecast windows, reminder queues and Excel round-trip passed');
