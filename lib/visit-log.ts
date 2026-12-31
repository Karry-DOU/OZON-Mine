export const visitModules = {
  entry:'网站入口',
  overview:'库存总览',
  'stock-period':'库存周期对比',
  alerts:'补货提醒',
  clusters:'集群 / 店铺分析',
  inactivity:'滞销预警',
  advertising:'广告监控',
  prices:'价格监控',
  'sku-categories':'货号管理',
  finance:'订单监控',
  returns:'退货情况',
  plans:'补货计划',
  stopped:'停售货号',
  stores:'店铺与接口',
  accounts:'网站设置',
  'access-records':'访问记录',
} as const;

export type VisitModule = keyof typeof visitModules;
export const anonymousVisitor = '匿名访客';
export function isVisitModule(value:unknown):value is VisitModule {
  return typeof value==='string' && Object.hasOwn(visitModules,value);
}
export type VisitRow = {id:number; at:string; account:string; module:VisitModule};
export type VisitPage = {rows:VisitRow[]; nextCursor:string|null};
