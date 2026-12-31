'use client';


import {Activity,Boxes,ChartNoAxesCombined,Database,PackageCheck,Plug,ShieldCheck,Tags,SlidersHorizontal,Wallet} from 'lucide-react';
import './operations-merge.css';

export const stockPages=[['overview','集群分析'],['stock-period','周期对比']];
export const stockViews=[['clusters','库存明细'],['alerts','补货提醒'],['plans','补货计划']];
export const parentView=(view:string)=>view==='stock-period'||stockViews.some(([id])=>id===view)?'overview':view;
export const groups=[
  {title:'销售',icon:ChartNoAxesCombined,items:[['sales','销售分析'],['finance','订单监控'],['orderTools','订单工具']]},
  {title:'广告',icon:Activity,items:[['adReport','周期分析'],['advertising','广告监控'],['adTools','投放工具']]},
  {title:'库存',icon:Boxes,items:[['overview','库存总览'],['inactivity','滞销预警'],['storage','超时存储'],['stopped','停售货号']]},
  {title:'退货',icon:PackageCheck,items:[['returnReport','退货分析'],['returns','退货监控'],['returnTools','退货工具']]},
  {title:'价格',icon:SlidersHorizontal,items:[['prices','价格监控']]},
  {title:'商品',icon:Tags,items:[['skuReport','商品档案']]},
  {title:'数据',icon:Database,items:[['dataCenter','数据中心']]},
  {title:'汇率',icon:Wallet,items:[['fx','汇率管理']]},
  {title:'店铺',icon:Plug,items:[['opsStores','API 配置']]},
  {title:'设置',icon:ShieldCheck,items:[['accounts','网站权限'],['fees','计费类型'],['strategy','补货策略']]},
];
export const operations:Record<string,number>={sales:0,skuReport:1,dataCenter:2,adReport:5,opsStores:7,returnReport:8,storage:10,fx:11,fees:12,finance:0,advertising:5,returns:8};
export const monitorViews=['finance','advertising','returns'];
import {localMerge} from '../lib/workspace';
export {localMerge};
