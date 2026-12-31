import test from 'node:test';
import assert from 'node:assert/strict';
import {cents} from '../lib/order-finance.ts';
import {decodeAccrual} from '../lib/finance-accrual.ts';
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
