import assert from 'node:assert/strict';
import {deliveryKey,validMinimum,withMinimum} from '../lib/delivery-minimum.ts';
const rule={storeId:'s',clientId:'a',offer:'X'};
for(const field of Object.keys(rule))assert.notEqual(deliveryKey(rule),deliveryKey({...rule,[field]:'b'}));
for(const invalid of [-1,0,1.5,1000001,undefined,'1'])assert.equal(validMinimum(invalid),false);
for(const valid of [1,1000000,null])assert.equal(validMinimum(valid),true);
assert.deepEqual([null,0,3,7,12].map(quantity=>withMinimum({quantity},7).quantity),[null,0,7,7,12]);
assert.equal(withMinimum({quantity:3}).quantity,3);
console.log('Delivery checks passed');