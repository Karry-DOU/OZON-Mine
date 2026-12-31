import test from 'node:test';
import assert from 'node:assert/strict';
import {cents} from '../lib/order-finance.ts';
import {decodeAccrual} from '../lib/finance-accrual.ts';
import {cloudSettlement} from '../lib/cloud-settlement.ts';
import {productIndex,projectDays} from '../lib/lite-master.ts';
import {syncReason} from '../lib/cloud-diagnostics.ts';

const day='2026-01-02';
const money=(amount,currency='rub')=>({amount,currency});
const record={accrual_id:'mock-123',total_amount:money('-12.345','RuB')};

test('finance rounds signed decimal magnitudes before applying the sign',()=>{
 for(const [raw,expected] of [['-12.345',-1235],['0.005',1],[-0.005,-1],['-0.0049',0],
  [1.005,101],['9.9999',1000],['123.4567890123456789',12346],['0',0],
  ['−1 234,555 ₽',-123456],['90071992547409.914',Number.MAX_SAFE_INTEGER]]){
  assert.equal(cents(raw),expected);
 }
});
test('missing, malformed and out-of-range amounts fail with a bounded, safe preview',()=>{
 for(const raw of [NaN,Infinity,undefined,null,' ','',false,[0],{},'bad','1.2.3','90071992547409.915','-90071992547409.92']){
  assert.throws(()=>cents(raw),/金额.*原值/);
 }
 assert.throws(()=>cents('invalid'+'x'.repeat(500)),error=>error.message.includes('invalid')&&error.message.length<120);
 for(const raw of ['Api-Key: never-show','Cookie: never-show','Bearer never-show',{token:'never-show'}]){
  assert.throws(()=>cents(raw),error=>!error.message.includes('never-show'));
 }
 assert.doesNotMatch(syncReason(new SyntaxError('malformed response never-show')),/never-show/);
});
test('mixed-case currencies reconcile with signed rounded charges',()=>{
 const entry=decodeAccrual({...record,non_item_fee:{type_id:42,accrued:money('-12.345','rub')}},day);
 assert.equal(entry.currency,'RUB');
 assert.equal(entry.total,-1235);
 assert.equal(entry.charges[0].amount,-1235);
 assert.equal(entry.unresolved,false);
});
test('accrual failures include the operation and exact failing money field',()=>{
 for(const [field,source] of [
  ['total_amount.amount',{total_amount:money(null)}],
  ['posting.products[0]',{posting:{products:[null]}}],
  ['non_item_fee.accrued.amount',{non_item_fee:{type_id:42}}],
  ['non_item_fee.accrued.currency',{non_item_fee:{accrued:money('1','usd')}}],
  ['posting.products[0].commission.sale_amount.amount',{posting:{products:[{sku:5,commission:{sale_amount:money('')}}]}}],
  ['posting.products[0].delivery.services[0].accrued.amount',{posting:{products:[{delivery:{services:[{accrued:money('bad')}]}}]}}],
  ['item_fees.fees[0].fees[0].accrued.amount',{item_fees:{fees:[{sku:42,fees:[{accrued:money('token=never-show')}]}]}}],
 ]){
  assert.throws(()=>decodeAccrual({...record,...source},day),error=>{
   assert.match(error.message,/accrual_id=mock-123/);
   assert.ok(error.message.includes(field));
   assert.doesNotMatch(error.message,/never-show/);
   return true;
  });
 }
});

const fee=(type_id,value)=>({type_id,accrued:money(value)});
test('by-day expenses use realized amounts, service detail or its subtotal exactly once',()=>{
 const product={sku:42,quantity:2,commission:{sale_amount:money('1000'),seller_price:money('500'),
  commission:money('-100'),sale_commission:null,bonus:money('30'),coinvestment:money('4'),sale_price:money('450')},
  delivery:{total_accrued:money('-60'),services:[fee(28,'-40'),fee(32,'-20')]}};
 const posting={accrual_id:'sale',accrued_category:'POSTING',unit_number:'box',total_amount:money('840'),posting:{products:[product]}};
 const lines=entry=>decodeAccrual(entry,day).charges.map(c=>[c.name,c.amount,c.sku,c.settledUnits??null]);
 assert.deepEqual(lines(posting),[['销售入账',100000,'42',2],['销售佣金',-10000,'42',null],
  ['最后一公里',-4000,'42',null],['物流费',-2000,'42',null]]);
 product.delivery.services=[];
 assert.deepEqual(lines(posting).at(-1),['配送服务合计',-6000,'42',null]);
 product.delivery.services=[fee(28,-40)];
 const mismatch=decodeAccrual(posting,day);
 assert.equal(mismatch.unresolved,true);
 assert.match(mismatch.unresolvedReason,/delivery.services.*total_accrued/);
 assert.deepEqual(lines(posting),[['未拆分流水 · 待核实',84000,'42',null]]);
 assert.deepEqual(lines({accrual_id:'reverse',total_amount:money(-180),posting:{products:[{
  sku:42,quantity:1,commission:{sale_amount:money(-200),commission:money(20),sale_commission:money(30)}
 }]}}),[['销售冲回',-20000,'42',-1],['销售佣金',2000,'42',null]]);
 assert.deepEqual(lines({accrual_id:'old',total_amount:money(9),posting:{products:[{sku:42,
   commission:{seller_price:money(10),sale_commission:money(-1)}}]}}),
   [['销售入账',1000,'42',null],['销售佣金',-100,'42',null]]);
});
test('explicit partner amounts reconcile once, including reversals, without using bonus points or a subset',()=>{
 const posting=(total,products)=>decodeAccrual({accrual_id:'partner',total_amount:money(total),posting:{products}},day);
 const sale={sku:42,quantity:1,commission:{sale_amount:money('90'),commission:money('-10'),coinvestment:money('3.15'),bonus:money('2')}};
 const refund={sku:43,quantity:1,commission:{sale_amount:money('-20'),commission:money('2'),coinvestment:money('-0.75')}};
 const products=[sale,refund];
 const entry=posting('64.40',products);
 assert.equal(entry.unresolved,false);
 assert.deepEqual(entry.charges.filter(c=>c.name==='合作伙伴计划').map(c=>[c.sku,c.amount]),[['42',315],['43',-75]]);
 assert.equal(entry.charges.reduce((n,c)=>n+c.amount,0),entry.total);
 assert.equal(posting('62',products).charges.length,4);
 for(const total of ['65.15','64','64.41']){
  const mismatch=posting(total,products);
  assert.match(mismatch.unresolvedReason,/coinvestment.*total_amount/);
  assert.deepEqual(mismatch.charges.map(c=>[c.name,c.amount]),[['未拆分流水 · 待核实',cents(total)]]);
 }
 const withService={...sale,delivery:{services:[{...fee(999,'3.15'),description:'Программы партнёров'}]}};
 assert.equal(posting('83.15',[withService]).charges.length,3);
 assert.match(posting('86.30',[withService]).unresolvedReason,/已有费用明细/);
 for(const invalid of [money(''),money('3.15','USD')]){
  assert.throws(()=>posting('83.15',[{...sale,commission:{...sale.commission,coinvestment:invalid}}]),/partner.*commission.coinvestment/);
 }
});

test('item, non-item and container charges preserve signs, codes and SKU attribution',()=>{
 const rows=[
  {item_fees:{fees:[{sku:42,quantity:3,fees:[fee(46,'-2'),fee(41,'-3')]}]}},
  {non_item_fee:fee(10,'5')},
  {container_fees:{fees:[fee(39,'-5')]}},
  {item_fees:{fees:[{sku:42,...fee(46,'-5')}]}}
 ];
 const r=rows.map((row,i)=>decodeAccrual({...row,accrual_id:String(i+1),total_amount:money(i===1?5:-5)},day));
 assert.deepEqual(r.flatMap(e=>e.charges.map(c=>[c.code,c.amount,c.sku])),
  [['46',-200,'42'],['41',-300,'42'],['10',500,''],['39',-500,''],['46',-500,'42']]);
 assert.throws(()=>decodeAccrual({...record,posting:{products:[{delivery:{total_accrued:money('')}}]}},day),/total_accrued.amount/);
});

const product=(since,purchase)=>({tab:'产品参数',cells:['A','42',since,'item','Toy','T','S',null,purchase,1,0]});
const rule=(code,group,sub,method='按流水')=>({tab:'费用映射',cells:[code,sub,group,sub,method,null,null]});
const products=[product('2025-01-01',5),product(day,9),product('2026-02-01',99)];
const master=[...products,rule('69','平台费用','销售佣金'),rule('46','仓储费用','仓储费-具体'),
 rule('10','赔偿与调整','赔偿费-具体'),rule('87','结算相关','非支出'),rule('9','退货费用','退货','仅核对')];
const row=(type,amount,id)=>[day,'Shop','42','Toy','abc',type,amount,amount,'AO',id];
const block={day,kind:'seller',storeId:'A',shop:'Shop',returns:[],prices:['100'],
 orderLines:[[day,'Shop','42','Toy','order','p','delivered',5,500]],
 finance:[row('销售入账',600,'sale'),row('销售冲回',-100,'refund'),row('销售佣金',-30,'sale'),row('退佣',6,'refund'),
  row('仓储费',-9,'storage'),row('赔偿',5,'credit'),row('非支出',-500,'reconcile'),row('仅核对',-23,'exclude')],
 feeCodes:['','','69','69','46','10','87','9'],settledUnits:{0:3,1:-1}};
function summary(raw=block,records=master,rates={[day]:10}){
 const {days:[d],financeSources}=projectDays([raw],records);
 return cloudSettlement({finance:d.finance,orders:d.orderLines,product:productIndex(records),sources:financeSources,dates:new Set([day]),rates});
}
test('partner and service credits stay separate from sales and reconcile against SKU costs',()=>{
 const original='Пересчёт стоимости услуг';
 const rules=[...master,{tab:'费用映射',cells:[null,'服务费用重新核算','店铺服务','店铺服务费-具体','按流水',null,original]}];
 const result=summary({...block,finance:[row('销售入账',90,'order'),row('销售冲回',-20,'back'),
  row('销售佣金',-10,'order'),row('销售佣金',2,'back'),row('合作伙伴计划',3.15,'order'),
  row('合作伙伴计划',-0.75,'back'),row('服务费调整',1.23,'service')],
  feeCodes:['','','69','69','','','154'],feeOriginals:{6:original},settledUnits:{0:1,1:-1}},rules);
 assert.equal(result.rev,70);
 assert.deepEqual(result.expenses,{lines:[['平台费用',8],['店铺服务费',-1.23],['待分类 · 合作伙伴计划',-2.4]],
  positive:8,credit:-3.63,net:4.37});
 assert.equal(result.expenseRows[0].slice(4).reduce((s,n)=>s+cents(n),0),437);
 assert.equal(result.profit,65.63);
});
test('native expense columns, signed net subjects, overrides and settled cost use the effective version',()=>{
 const corrected={tab:'数据修正',cells:['A',day,'storage','42','费用金额','46',-9,-9,'修正',-12,'checked']};
 const result=summary(block,[...master,corrected]);
 assert.equal(result.rev,500);
 assert.deepEqual(result.expenses,{lines:[['平台费用',24],['仓储费',12],['赔偿费',-5]],positive:36,credit:-5,net:31});
 assert.deepEqual(result.expenseRows,[['Shop','42','Toy',200,0,0,12,0,0,-5,0,0,24,0,0,0]]);
 assert.deepEqual(result.skuRows,[['Shop','42','Toy',5,500,2,500,200,31,269]]);
 assert.equal(result.profit,269);assert.equal(result.margin,269/500);
 assert.equal(result.quoteMean,10);assert.equal(result.quoteThrough,day);
 assert.equal(block.finance[4][7],-9);
});
test('incomplete costs, old partitions and unresolved charges never erase known settlement or invent profit',()=>{
 const mixed=summary({...block,finance:[...block.finance,row('未拆分流水 · 待核实',-55,'bad')]});
 assert.equal(mixed.rev,500);assert.equal(mixed.expenses.net,28);
 assert.equal(mixed.profit,null);assert.equal(mixed.problems[0][2],'bad');
 assert.match(mixed.notes.join(' '),/含 1 条未拆分流水待核实/);
 for(const result of [summary(block,master,{}),summary(block,[product(day,null)]),summary({...block,settledUnits:undefined})]){
  assert.equal(result.rev,500);assert.equal(result.profit,null);assert.equal(result.margin,null);
  assert.equal(result.expenseRows[0][3],null);assert.equal(result.skuRows[0][9],null);
 }
 const onlyFees=summary({...block,finance:[row('其他',-10,'fee')]},[]);
 assert.equal(onlyFees.rev,null);assert.equal(onlyFees.expenses.net,10);assert.match(onlyFees.expenses.lines[0][0],/待分类/);
 const offset=summary({...block,finance:[row('销售入账',10,'s'),row('销售冲回',-10,'r')]});
 assert.equal(offset.rev,0);assert.equal(offset.margin,null);
 assert.throws(()=>summary({...block,finance:[row('销售入账',null,'bad')]}),/金额缺失/);
});
test('a posted zero is distinct from no settlement and fractional FX rounds once per line',()=>{
 const free=decodeAccrual({accrual_id:'zero',total_amount:money(0),posting:{products:[{sku:42,
  commission:{sale_amount:money('0.00'),seller_price:money(80)}}]}},day);
 assert.equal(free.charges[0].amount,0);
 assert.equal(free.charges[0].name,'销售入账');
 const fractional=summary({...block,finance:[row('销售入账',12,'s')],settledUnits:{0:1}},[product(day,0)],{[day]:1.005});
 assert.equal(fractional.expenseRows[0][3],1.01);
 assert.equal(fractional.profit,10.99);
});
