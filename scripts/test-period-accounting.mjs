import test from 'node:test';
import assert from 'node:assert/strict';
import Excel from 'exceljs';
import {periodLedger,syncedPeriod} from '../lib/period-accounting.ts';
import {originalPeriod} from '../lib/original-period.ts';
import {projectDays,validateRow} from '../lib/lite-master.ts';

const rule=(m,s='其他费用-平摊',name='Проверка',code=null)=>({tab:'费用映射',line:1,
 cells:[code,'示例',s.startsWith('结算')?'结算相关':'其他',s,m,null,name]});
const day='2026-12-01';
test('Allocate signed amounts once per store and period, respecting zero sales, duplicates and excluded lines',()=>{
 const period=periodLedger();
 for(const id of ['a','a','b'])for(const sku of ['1','2'])period.register(id,sku);
 const shared=rule('同店分摊').cells;
 period.sale('a','1',10);period.sale('a','2',30);
 for(const [store,sku,amount] of [['a','',-40],['b','',6],['a','2',-2],['c','',-2]]){
  period.charge({store,sku,amount,day,rule:shared});
 }
 const {rows,issues}=period.result();
 assert.deepEqual(rows.map(r=>r.shared),[10,30,-3,-3]);
 assert.equal(issues.length,2);
 assert.deepEqual(period.result().rows,rows);
});
test('Recalculate allocation from corrected order and fee values and preserve source and signed net',()=>{
 const raw=[{kind:'seller',storeId:'a',day,orderLines:['1','2'].map(k=>[day,'a',k,'','','p'+k,'ok',1,10]),prices:['10','10'],
  finance:[[day,'a','','','','source',-40,-40,'AO','z']],feeCodes:['3'],returns:[]}];
 const master=[rule('同店分摊',undefined,undefined,'3'),...['1','2'].map(k=>({tab:'产品参数',cells:['a',k,day]}))];
 const edits=[['p1','1','订单单价',null,10,30],['z',null,'费用金额','3',-40,-20]].map(([id,sku,field,code,before,after])=>
  ({tab:'数据修正',cells:['a',day,id,sku,field,code,before,before,'修正',after,'核对']}));
 const {facts,totals}=projectDays(raw,[...master,...edits]);
 assert.deepEqual(syncedPeriod({master,end:day,facts,totals}).rows.map(r=>r.shared),[15,5]);
 assert.equal(totals.fees,-20);assert.equal(raw[0].finance[0][7],-40);
 assert.throws(()=>syncedPeriod({master,end:day,facts,totals:{sales:1}}),/暂停分摊/);
});
test('Read original sources by period, retain settlement signs and exclude duplicate finance amounts',()=>{
 const book=new Excel.Workbook(),tab=(name,records)=>{
  const sheet=book.addWorksheet(name);
  records.forEach((row,i)=>{if(Array.isArray(row))sheet.getRow(i+1).values=row;
   else for(const [col,value] of Object.entries(row))sheet.getCell(col+(i+1)).value=value});
 };
 tab('期间汇率',[['','类型','期间','开始日','结束日'],[1,'月',46357,46357,46387],[2,'周','W1',46356,46362]]);
 tab('商品档案',[['SKU','','','','','店铺'],[123,'','','','','Shop']]);
 tab('订单详情',[{E:'日期',N:'发货的金额',Q:'SKU'},{E:46357,N:60,Q:123}]);
 tab('经济状况',[{Y:'店铺',AA:'计费日期',AC:'原始计费类型',AE:'SKU',AG:'数量',AH:'卖家售价',AO:'总计金额（卢布）'},
  ...[['Продажа',46356,2,25,13],['Продажа',46357,2,85,60],['Возврат',46357,1,5,4],
   ['Скидка',46357,0,0,12],['Склад',46357,0,0,-100],['Показ',46357,0,0,-60],['Плата',46357,0,0,-1]]
   .map(([AC,AA,AG,AH,AO])=>({Y:'shop',AE:AC==='Склад'||AC==='Показ'?'':123,AC,AA,AG,AH,AO}))]);
 tab('超时存储费',[{F:'日期',G:'SKU',Q:'刊登费用（计费金额）'},{F:46357,G:123,Q:9},{F:46388,G:123,Q:99}]);
 tab('推广分析',[[''],{A:'业务周',G:'SKU',I:'工具',J:'投放位置',L:'花费',Z:'业务年',AC:'月初',AI:'SKU',AK:'推广类型',AL:'位置',AN:'花费',BG:'处理日',BK:'SKU',BT:'费用'},
  {A:'W1',G:123,I:'按点击付费',J:'搜索',L:3,Z:2026,AC:46357,AI:123,AK:'按订单付费：所选的商品',AN:6,BG:46357,BK:123,BL:456,BT:2},
  {A:'W1',G:123,I:'按点击付费',J:'其他',L:30,Z:2026}]);
 const rules=[rule('结算销售','结算相关-具体','Продажа'),rule('退佣冲销','佣金相关-具体','Возврат'),
  rule('仅核对','结算相关-具体','Скидка'),rule('超时明细','仓储费-超时另计','Склад'),
  rule('推广分析','推广费-平摊','Показ'),rule('按流水','推广费-具体','Плата')];
 for(const r of rules)validateRow(r,new Set());
 for(const [start,end,qty,revenue,ad] of [[day,'2026-12-31',1,64,9],['2026-11-30','2026-12-06',3,89,6]]){
  const {rows:[row],issues}=originalPeriod(book,rules,start,end);
  assert.deepEqual(issues,[]);assert.equal(row.quantity,qty);assert.equal(row.revenue,revenue);
  assert.deepEqual(row.costs,{'佣金相关':-4,'仓储费':9,'推广费':ad});
 }
 assert.throws(()=>originalPeriod(book,rules,day,day),/完整周或月/);
});
