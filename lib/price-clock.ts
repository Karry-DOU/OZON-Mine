export const PRICE_HOUR=3600000;
export const PRICE_CLOCK_GRACE=30*60000;
export function beijingDateTime(value:number){
 const local=new Date(value+8*PRICE_HOUR).toISOString();
 return local.slice(0,10)+' '+local.slice(11,16);
}
export function scheduledTime(day:string,hour:string){
 if(!/^\d{4}-\d\d-\d\d$/.test(day)||!/^([01]\d|2[0-3])$/.test(hour))return null;
 const at=Date.parse(day+'T'+hour+':00:00+08:00');
 return Number.isFinite(at)&&beijingDateTime(at)===day+' '+hour+':00'?at:null;
}
export function validDue(at:unknown,now:number):at is number{
 return typeof at==='number'&&Number.isSafeInteger(at)&&at%PRICE_HOUR===0&&at>now&&at<=253402271999999;
}
export type PriceClockRow={daily?:number;dailyParent?:string;id:string;due:number;status:string;count:number;submitted:number;synced:number;pending:number;failed:number;skipped:number;error?:string};
