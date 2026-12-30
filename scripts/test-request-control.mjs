import test from 'node:test';
import assert from 'node:assert/strict';
import {latestRead,wasCancelled} from '../app/request-control.ts';

test('late decoded data cannot replace new selection',async()=>{
  const slot=latestRead(),slow=Promise.withResolvers();
  const old=slot.run(()=>slow.promise);
  assert.equal(await slot.run(async()=>'new'),'new');
  slow.resolve('old');
  await assert.rejects(old,wasCancelled);
});
test('cleanup aborts active fetch and is idempotent',async()=>{
  const slot=latestRead();
  const value=slot.run(signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))));
  slot.cancel();slot.cancel();
  await assert.rejects(value,wasCancelled);
});
test('old finally cannot remove current controller',async()=>{
  const slot=latestRead(),slow=Promise.withResolvers(),fresh=Promise.withResolvers();
  const first=slot.run(()=>slow.promise),second=slot.run(()=>fresh.promise);
  slow.resolve();await assert.rejects(first,wasCancelled);
  slot.cancel();fresh.resolve();await assert.rejects(second,wasCancelled);
});
test('decode, timeout and network errors stay visible',async()=>{
  for(const e of [new SyntaxError(),new DOMException('timed out','TimeoutError'),new TypeError('offline')]){
    assert.equal(wasCancelled(e),false);
    await assert.rejects(latestRead().run(async()=>{throw e}),error=>error===e);
  }
});
