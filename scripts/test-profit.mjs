import test from 'node:test';
import assert from 'node:assert/strict';
import {estimate,amountsFor} from '../lib/profit.ts';
import {sheetEstimate,sheetDefaults,tier} from '../lib/sheet-profit.ts';

const fees={purchase:30,inbound:4,commission:10,transport:5,delivery:2,acquiring:1,other:3};
for(const revenue of [0,null,-1,Infinity])test('invalid revenue '+revenue,()=>assert.equal(estimate(revenue,fees).profit,null));
test('commission rounds to cents',()=>assert.equal(estimate(100.06,fees).charges.commission,10.01));
test('packing defaults to zero',()=>assert.equal(estimate(100,fees).profit,45));
test('packing included once',()=>assert.equal(estimate(100,{...fees,packing:2}).profit,43));
test('missing purchase means incomplete',()=>assert.equal(estimate(100,{...fees,purchase:null}).margin,null));
test('negative margin remains visible',()=>assert.equal(estimate(100,{...fees,purchase:80}).margin,-5));
test('currency mismatch ignores override',()=>assert.equal(amountsFor({apiFees:fees,promoCurrency:'RUB'},{currency:'USD',overrides:{purchase:1}}).purchase,30));
for(const [price,band] of [[100,'low'],[100.01,'mid'],[300,'mid'],[301,'high'],[500000,'high'],[500001,'top']])
  test('commission tier '+price,()=>assert.equal(tier(price),band));
const inputs={...sheetDefaults,fx:10,purchase:40,packing:5,returns:10,scrap:20,high:10,routeHigh:50,handover:5,reverse:30,returnExtra:10,acquiring:2,tax:0};
const calc=overrides=>sheetEstimate(1000,{...inputs,...overrides});
test('stack forward, last mile, returns, fees and ads',()=>{
  const r=calc();
  assert.deepEqual([r.retained,r.forward,r.back,r.commission,r.card,r.ad,r.payout],[900,80,4,90,18,100,608]);
  assert.equal(r.stock,46);assert.ok(Math.abs(r.profit-14.8)<1e-8);
});
test('FX changes receipts only',()=>{assert.equal(calc({fx:20}).received,30.4);assert.equal(calc({fx:20}).stock,46)});
test('missing cost flag',()=>assert.ok(Number.isNaN(calc({purchase:undefined}).profit)));
test('invalid FX cannot give finite profit',()=>assert.ok(!Number.isFinite(calc({fx:0}).profit)));
test('loss reflected in margin',()=>assert.ok(calc({purchase:100}).margin<0));
test('retained revenue ads',()=>assert.equal(calc({adsBase:2}).ad,90));
