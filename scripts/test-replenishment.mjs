import test from 'node:test';
import assert from 'node:assert/strict';
import {shiftDay,estimateDemand,projectInventory} from '../lib/replenishment.ts';
import {withMinimum} from '../lib/delivery-minimum.ts';

const start='2026-01-01',days=10;
const snapshots=Array.from({length:days},(_,i)=>({date:shiftDay(start,i),observation:{min:i<7?5:0,samples:2,first:start+'T00:00Z',last:start+'T06:00Z'}}));
const demand=options=>estimateDemand({start,end:shiftDay(start,days),recent:70,comparison:50,days,basis:'recent',direction:'from',enabled:true,snapshots,sales:[{date:start,quantity:70}],...options});
test('7 stocked days correct 3 outages',()=>assert.equal(demand().daily,10));
test('never decrease',()=>assert.equal(demand({sales:[]}).daily,7));
test('cap correction at double',()=>assert.equal(demand({days:20,snapshots:[...snapshots,...snapshots.slice(7).map((x,i)=>({...x,date:shiftDay(start,10+i)})),{...snapshots[8],date:shiftDay(start,13)}],end:shiftDay(start,20)}).daily,7));
for(const [label,opts,expected] of [
  ['too few days',{snapshots:snapshots.slice(1)},7],['disabled',{enabled:false},7],['destination',{direction:'to'},7],
  ['historical',{basis:'comparison'},5],['zero',{recent:0},0],['new SKU',{recent:null},null],
  ['short sampling',{snapshots:snapshots.map(x=>({...x,observation:{...x.observation,last:start+'T05:59Z'}}))},7]
])test(label,()=>assert.equal(demand(opts).daily,expected));
const project=(plans=[],daily=2)=>projectInventory(0,daily,{lead:2,safety:1,target:10},plans,true,start);
const plan={status:'shipped',quantity:10,received:3,eta:shiftDay(start,1)};
test('partial receipt deducts only remaining',()=>assert.equal(project([plan]).quantity,13));
test('overdue excluded',()=>{const p=project([{...plan,eta:shiftDay(start,-1)}]);assert.equal(p.overdue,7);assert.equal(p.quantity,20)});
test('late arrival excluded',()=>assert.equal(project([{...plan,eta:shiftDay(start,11)}]).datedInbound,0));
test('cancelled excluded',()=>assert.equal(project([{...plan,status:'cancelled'}]).quantity,20));
test('unknown demand',()=>assert.equal(project([],null).quantity,null));
test('zero sales',()=>assert.equal(project([],0).status,'quiet'));
for(const [quantity,expected] of [[null,null],[0,0],[3,10],[12,12]])
  test('minimum without case rounding '+quantity,()=>assert.equal(withMinimum({quantity},10).quantity,expected));
