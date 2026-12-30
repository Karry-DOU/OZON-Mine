import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,openSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.chdir(root);
const url='http://127.0.0.1:5206/';
const open=()=>spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{detached:true,stdio:'ignore',windowsHide:true}).unref();
async function ready(){try{const r=await fetch(url,{signal:AbortSignal.timeout(2500)});return r.ok&&(await r.text()).includes('Ozon');}catch{return false;}}
if(await ready()){open();process.exit(0);}
if(!existsSync('.dev.vars'))throw new Error('Missing .dev.vars. See README.md.');
if(!existsSync('node_modules/vinext'))throw new Error('Dependencies missing. Run npm ci first.');
mkdirSync('.sites-runtime',{recursive:true});
const out=openSync('.sites-runtime/monitor-out.log','a'),err=openSync('.sites-runtime/monitor-error.log','a');
const child=spawn(process.execPath,['scripts/run-framework.mjs','dev','--hostname','127.0.0.1','--port','5206'],{cwd:root,detached:true,stdio:['ignore',out,err],windowsHide:true});
writeFileSync('.sites-runtime/monitor.pid',String(child.pid));child.unref();
for(let i=0;i<30;i++){if(await ready()){open();process.exit(0);}await new Promise(r=>setTimeout(r,1000));}
throw new Error('Startup timed out. See .sites-runtime/monitor-error.log.');
