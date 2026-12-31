import test from 'node:test';
import assert from 'node:assert/strict';
import {orderLineCents,OrderPriceError} from '../lib/cloud-price.ts';

const endpoint='/v3/posting/fbo/list';
function parse(price,products=[],quantity=1){
 const item={sku:42,offer_id:'toy-42',price,quantity,name:'Toy'};
 const posting={posting_number:'test-001',status:'delivered',products:[item],
  financial_data:{products},headers:{'Api-Key':'never-show','Client-Id':'never-show',Cookie:'never-show'}};
 return orderLineCents('Test shop',endpoint,posting,item,quantity);
}
test('Ozon decimal prices are multiplied before rounding the line to kopecks',()=>{
 for(const [price,expected] of [['16567.0000',1656700],['2990.5000',299050],['123.4567',12346],
  ['0.0000',0],['16567',1656700],[16567,1656700],[16567.5,1656750],[' 1200.00 ',120000],
  ['1.00500000',101],['.1234',12],['0.000000',0],[0,0]]){
  assert.equal(parse(price),expected);
 }
 assert.equal(parse('123.4567',[],3),37037);
 assert.equal(parse('0.0049',[],2),1);
 assert.equal(parse('0.0000',[{sku:42,price:'9'}]),0);
});
test('only missing prices use the unique financial product with matching SKU',()=>{
 for(const price of [null,undefined,'','  ']){
  assert.equal(parse(price,[{sku:41,price:'999'},{sku:'42',price:'12.3456'}]),1235);
 }
 assert.equal(parse(null,[{sku:42,price:0}]),0);
});
test('FBS v4 uses the matching financial price and identifies the endpoint on errors',t=>{
 const fbs='/v4/posting/fbs/list';
 const item={sku:42,quantity:2,name:'Toy'};
 const p={posting_number:'fbs-1',status:'delivered',products:[item]};
 const cents=()=>orderLineCents('Test shop',fbs,p,item,item.quantity);
 const log=t.mock.method(console,'error',()=>{});
 assert.throws(cents,error=>error instanceof OrderPriceError&&error.message.includes(fbs));
 assert.equal(log.mock.calls[0].arguments[0].endpoint,fbs);
 p.financial_data={products:[{sku:'42',price:'123.4567'}]};
 assert.equal(cents(),24691);
});
test('rejected prices identify the posting and SKU without exposing credentials',t=>{
 const log=t.mock.method(console,'error',()=>{});
 function reject(raw,products=[],quantity=1){
  const before=log.mock.callCount();
  assert.throws(()=>parse(raw,products,quantity),error=>{
   assert.ok(error instanceof OrderPriceError);
   assert.equal(log.mock.callCount(),before+1);
   const [entry]=log.mock.calls.at(-1).arguments;
   const context=JSON.parse(error.message.slice(error.message.indexOf('{')));
   for(const [k,v] of Object.entries({store:'Test shop',endpoint,posting_number:'test-001',status:'delivered',
    sku:42,offer_id:'toy-42',rawPriceType:typeof raw})){
    assert.equal(entry[k],v);assert.equal(context[k],v);
   }
   assert.equal(entry.rawPrice,context.rawPrice);
   assert.ok(entry.rawPrice.length<=80);
   assert.doesNotMatch(JSON.stringify(entry)+error.message,/never-show|api-key|client-id|cookie/i);
   return true;
  });
  return log.mock.calls.at(-1).arguments[0];
 }
 for(const raw of ['',null,undefined,'-10.00','NaN','16,567 RUB',{},NaN,Infinity,-Infinity,-10,
  'Infinity','1e3','1E-2','1 000','12,50','12₽',true,[],'.','12.','1.2.3','x'.repeat(100),'0.0049']){
  assert.equal(reject(raw).rawPrice,(JSON.stringify(raw)??'undefined').slice(0,80));
 }
 reject('bad',[{sku:42,price:5}]);
 reject(null,[{sku:41,price:5}]);
 reject(null,[{sku:42,price:5},{sku:'42',price:5}]);
 reject('',[{sku:42,price:'1e9'}]);
 reject('',[{sku:42,price:'1',currency_code:'USD'}]);
 reject('90071992547409.92');
 reject('90071992547409.91',[],2);
 for(const hidden of [{'Api-Key':'never-show'},'Client-Id: never-show','Cookie: never-show']){
  assert.equal(reject(hidden).rawPrice,'[redacted]');
 }
});
