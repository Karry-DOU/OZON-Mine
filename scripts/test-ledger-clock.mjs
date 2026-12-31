import test from 'node:test';
import assert from 'node:assert/strict';
import {runClock} from './ledger-clock-runner.mjs';
const config={SITES_URL:'https://test.invalid/',LEDGER_CLOCK_TOKEN:'offline'};
test('clock runner skips missing secrets and bounds retries, waits and deadline',async()=>{
 let time=0,calls=0;
 const now=()=>time,pause=async ms=>{time+=ms};
 const send=async(url,opts)=>{
  assert.equal(url.pathname,'/api/ledger-clock');
  assert.equal(opts.redirect,'manual');
  assert.equal(JSON.parse(opts.body).action,calls?'tick':'ensure');
  calls++;
  return Response.json({running:true,busy:true});
 };
 await runClock({},send);
 assert.equal(calls,0);
 await runClock(config,send,now,pause);
 assert.equal(time,600000);
 calls=0;
 await assert.rejects(runClock(config,async()=>{calls++;throw Error('network')},now,pause));
 assert.equal(calls,4);
});
test('runner resumes after a wait and surfaces failed batches without logging the response',async()=>{
 const steps=[{running:true},{running:true,waitMs:1000},{running:false,job:{failed:true}}];
 let waits=0;
 await assert.rejects(runClock(config,async()=>Response.json(steps.shift()),Date.now,async()=>{waits++}),/未发布/);
 assert.equal(waits,1);
 assert.equal(steps.length,0);
});
