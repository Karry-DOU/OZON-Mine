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

test('private Sites uses separate dispatch and app credentials, with a read-only probe',async()=>{
 const options={...config,SITES_URL:'https://demo.chatgpt.site',SITES_API_TOKEN:'gateway',LEDGER_CLOCK_STATUS_ONLY:'true'};
 let calls=0;
 const send=async(url,request)=>{
  calls++;
  assert.equal(request.headers['OAI-Sites-Authorization'],'Bearer gateway');
  assert.equal(request.headers.authorization,'Bearer offline');
  assert.equal(request.redirect,'manual');
  assert.equal(JSON.parse(request.body).action,'status');
  return Response.json({running:true,autoEnabled:false});
 };
 assert.match(await runClock(options,send),/已暂停/);
 await assert.rejects(runClock({...options,SITES_URL:'https://demo.chatgpt.site.example.org'},send));
 assert.equal(calls,1);
});
test('both credentials travel on ensure and tick, and redirects are refused',async()=>{
 const opts={...config,SITES_URL:'https://demo.chatgpt.site',SITES_API_TOKEN:'gateway'};
 const actions=[];
 await runClock(opts,async(url,r)=>{
  actions.push(JSON.parse(r.body).action);
  assert.equal(r.headers['OAI-Sites-Authorization'],'Bearer gateway');
  assert.equal(r.headers.authorization,'Bearer offline');
  return Response.json({running:actions.length===1});
 });
 assert.deepEqual(actions,['ensure','tick']);
 await assert.rejects(runClock(opts,async()=>Response.redirect('https://example.org/')));
});
