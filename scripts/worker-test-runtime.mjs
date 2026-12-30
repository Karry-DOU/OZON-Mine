// CI runs workerd. A socket-free runner executes the same bundle and assertions
// on machines where Miniflare cannot open its local HTTP control channel.
import * as Module from 'node:module';
import {DatabaseSync} from 'node:sqlite';

function memoryD1(){
  const db=new DatabaseSync(':memory:');
  function prepare(sql,values=[]){
    const statement=db.prepare(sql);
    function execute(){
      const results=statement.all(...values);
      return {success:true,results,meta:{changes:db.prepare('SELECT changes() n').get().n}};
    }
    return {
      bind:(...args)=>prepare(sql,args),
      run:execute,all:execute,
      first(column){
        const row=statement.get(...values);
        return (column?row?.[column]:row)??null;
      }
    };
  }
  return {
    prepare,close:()=>db.close(),
    batch(statements){
      db.exec('BEGIN');
      try{
        const results=statements.map(s=>s.run());
        db.exec('COMMIT');
        return Promise.resolve(results);
      }catch(error){
        db.exec('ROLLBACK');
        return Promise.reject(error);
      }
    }
  };
}

class SocketFreeWorker{
  constructor({bindings,outboundService}){
    const env={...bindings,DB:memoryD1()};
    this.env=env;
    this.original=globalThis.fetch;
    globalThis.fetch=async (url,init)=>outboundService(new Request(url,init));
    globalThis.testBindings=env;
    this.hooks=Module.registerHooks({
      resolve(name,context,next){
        if(name==='cloudflare:workers')return {url:'data:text/javascript,export const env=globalThis.testBindings',shortCircuit:true};
        return next(name,context);
      }
    });
    this.worker=import('../dist/server/index.js');
  }
  getD1Database(){return this.env.DB}
  async dispatchFetch(url,init){
    const pending=[];
    const response=await (await this.worker).default.fetch(new Request(url,init),this.env,{props:{},waitUntil(p){pending.push(p)}});
    await Promise.all(pending);
    return response;
  }
  dispose(){
    this.env.DB.close();
    this.hooks.deregister();
    globalThis.fetch=this.original;
    delete globalThis.testBindings;
  }
}
const runtime=process.env.CI||process.env.TEST_WORKERD||!Module.registerHooks?await import('miniflare'):null;
export const Miniflare=runtime?.Miniflare??SocketFreeWorker;
export const Response=runtime?.Response??globalThis.Response;
