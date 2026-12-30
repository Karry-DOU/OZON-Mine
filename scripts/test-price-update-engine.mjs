import test from 'node:test';
import assert from 'node:assert/strict';
import {priceEngine,PriceChanged} from '../lib/price-update-engine.ts';
import {roundSalePrice,targetSalePrice} from '../lib/price-rounding.ts';
import {inRange} from '../lib/daily-price.ts';

for(const [value,expected] of [[0,null],[-1,null],[0.49,null],[0.5,1],[2.5,3],[3.49,3],[1e10,1e10],[1e10+1,null],[Infinity,null]])
  test('decimal half-up '+value,()=>assert.equal(roundSalePrice(value),expected));
test('round only after projection',()=>assert.equal(targetSalePrice(1.15,100,10),12));
for(const n of [89,90,110,111])
  test('daily price guard '+n,()=>assert.equal(inRange(n,{min:90,max:110}),n===90||n===110));

function fixture(){
  const picks=['a','b','c'].map(offer=>({storeId:'s',offer,site:100,promo:100,siteCurrency:'RUB',promoCurrency:'RUB',target:120,required:120}));
  const shop={id:'s',name:'mock',clientId:'local',credentialTag:'test',rows:picks,targets:new Map(),fences:new Set()};
  const plans=new Map();
  const state={time:10000,promo:100,calls:0};
  const save=p=>plans.set(p.id,structuredClone(p));
  const engine=priceEngine({
    now:()=>state.time,uuid:()=>String(plans.size),context:()=>shop,
    live:(_,offers)=>new Map(offers.map(offer=>[offer,{offer,sku:offer,productId:offer,promo:state.promo,base:100,currency:'RUB'}])),
    persistLive:()=>{},read:id=>structuredClone(plans.get(id)),save,cas:p=>{save(p);return true},
    claim:()=>{},release:()=>{},acquireCheck:()=>null,
    send:()=>{state.calls++;if(state.timeout)throw Error('timeout');
      return {kind:'result',data:{result:[{offer_id:'a',updated:true,errors:[]},{offer_id:'b',updated:false,errors:[{code:'INVALID'}]}]}}}
  });
  return {picks,shop,state,engine,preview:()=>engine.preview(picks,'owner'),commit:()=>engine.commit('0','owner')};
}
test('duplicate selection',async()=>{const f=fixture();f.picks.push(f.picks[0]);await assert.rejects(f.preview(),/重复/)});
test('promo changes at preview',async()=>{const f=fixture();f.state.promo++;await assert.rejects(f.preview(),PriceChanged)});
for(const mode of ['expired','promo','credentials','fence']){
  test('blocked before send: '+mode,async()=>{
    const f=fixture(),p=await f.preview();
    if(mode==='expired')f.state.time=p.expiresAt+1;
    if(mode==='promo')f.state.promo++;
    if(mode==='credentials')f.shop.credentialTag='new';
    if(mode==='fence')f.shop.fences.add('b');
    await assert.rejects(f.commit(),PriceChanged);
    assert.equal(f.state.calls,0);
  });
}
test('isolate accepted, failed and unknown, retry only explicit failure',async()=>{
  const f=fixture();await f.preview();
  const p=await f.commit();
  assert.deepEqual(p.items.map(i=>[i.state,i.accepted]),[['pending',true],['failed',false],['pending',false]]);
  const retry=await f.engine.retry(p.id,'owner');
  assert.deepEqual(retry.items.map(i=>i.offer),['b']);
  assert.equal(retry.status,'preview');await f.commit();assert.equal(f.state.calls,1);
});
test('do not resend after timeout',async()=>{
  const f=fixture();f.state.timeout=true;await f.preview();await f.commit();
  await assert.rejects(f.engine.retry('0','owner'),/没有可以重试/);assert.equal(f.state.calls,1);
});
test('changed target cannot be retried',async()=>{
  const f=fixture();await f.preview();await f.commit();f.shop.targets.set('b','updated');
  await assert.rejects(f.engine.retry('0','owner'),PriceChanged);
});
