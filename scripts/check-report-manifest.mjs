import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const root=new URL('../public/',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('native-report.manifest.json',root),'utf8'));
for(const name of ['native-report.js','native-report.css','unified.css','report-layout.css']){
  const expected=manifest?.[name];
  let actual;
  try{
    const bytes=await readFile(new URL(name,root));
    actual=createHash('sha256').update(bytes).digest('hex').slice(0,12);
  }catch(error){
    actual='unreadable ('+error.code+')';
  }
  if(actual!==expected){
    console.error(name,'expected',expected,'actual',actual);
    process.exitCode=1;
  }else console.log(name,actual,'OK');
}
