import {env} from 'cloudflare:workers';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {readState,writeState,removeState,reply} from './server';

const secretKey='cloud-report:clock-secret',configKey='cloud-report:clock-config';
const revokedKey='cloud-report:clock-env-revoked';
type Config={enabled:boolean;kind:'all'|'seller'|'ads';days:number};
function validKind(value:unknown):value is Config['kind']{
 return value==='all'||value==='seller'||value==='ads';
}
export async function clockConfig():Promise<Config>{
 const value=await readState<Config>(configKey);
 if(value===null)return {enabled:true,kind:'all',days:2};
 if(typeof value.enabled!=='boolean'||!validKind(value.kind))throw Error('无效的自动同步配置');
 const days=Number.isInteger(value.days)&&value.days>=1&&value.days<=31?value.days:2;
 return {enabled:value.enabled,kind:value.kind,days};
}
const digest=(v:string)=>createHash('sha256').update(v).digest();
const environment=()=>(env as typeof env & {LEDGER_CLOCK_SECRET?:string}).LEDGER_CLOCK_SECRET;
async function verifier(){
 const secret=environment();
 // Revoking access must also stop an existing environment credential.
 if(secret&&!await readState<boolean>(revokedKey))return digest(secret);
 const hash=await readState<string>(secretKey);
 return typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)?Buffer.from(hash,'hex'):null;
}
export async function clockAuthorized(req:Request){
 const token=req.headers.get('authorization')?.match(/^Bearer ([^\s,]+)$/i)?.[1];
 if(!token)return false;
 const expected=await verifier();
 return !!expected&&timingSafeEqual(expected,digest(token));
}
export async function clockSettings(){
 return {clockConfigured:!!await verifier(),clockConfig:await clockConfig()};
}
export async function manageClock(body:{kind:string;config?:Partial<Config>}){
 if(body.kind==='clock-secret-revoke'){
  if(environment())await writeState(revokedKey,true);
  await removeState(secretKey);
  return reply({clockConfigured:false});
 }
 if(body.kind==='clock-secret-rotate'){
  if(environment()&&!await readState<boolean>(revokedKey))
   return reply({error:'环境密钥生效中，请先停用密钥再生成网页密钥'},409);
  const token=randomBytes(32).toString('hex');
  await writeState(secretKey,digest(token).toString('hex'));
  return reply({clockConfigured:true,token});
 }
 const config=body.config;
 if(body.kind!=='clock-config'||typeof config?.enabled!=='boolean'||!validKind(config.kind))
  return reply({error:'请核对自动同步配置'},400);
 const next={enabled:config.enabled,kind:config.kind,days:(await clockConfig()).days};
 await writeState(configKey,next);
 return reply({clockConfig:next});
}
