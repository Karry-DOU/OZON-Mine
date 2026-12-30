import {addSheet,workbook} from '../lib/workbook.ts';

type Period = Record<string,unknown> & {
  start:string; end:string; expenses?:{net?:number}; ad?:Record<string,unknown>;
  stock?:{lines?:unknown[][];stamp?:string;collected?:Record<string,string>};
};
type Ledger = {reportVersion:number; periods:Period[]; unresolved?:unknown[][]};
type Context = {ver:number; rates?:Record<string,number>;cancelled?:{s:string;d:string;k:string;i:number;a:number}[]};

const details = [
  ['skuRows','SKU 毛利','店铺 SKU 品名 销量 实际销售额 结算量 结算销售额 成本 费用 毛利润'],
  ['orderLines','订单明细','处理日期 店铺 SKU 品名 订单号 发货号 状态 数量 金额 原表行'],
  ['finance','结算明细','计费日期 店铺 SKU 品名 计费ID 类型 原始金额 结算取值 取值列 原表行'],
  ['expenseRows','SKU 支出','店铺 SKU 品名 成本 入库费 退仓费 仓储费 店铺服务费 推广费 赔偿费 尾程费 收单费 平台费 取消或退款费 其他费用 额外损失'],
  ['adLines','推广明细','截至 店铺 SKU 品名 工具 花费 展示 点击 原表行 活动ID'],
  ['campaignRows','广告活动','店铺 活动ID 工具 商品数 花费 展示 点击 CTR 有效行 总行'],
  ['returns','退货与取消','发起时间 店铺 SKU 品名 类型 货件编号 退货条码 件数 状态 退货原因 客户备注 退货ID 原表行'],
  ['problems','异常核对','店铺 区域 行号 SKU 原因 金额 类型'],
  ['bookStock','母版库存','周末 店铺 SKU 品名 区域 可售 待上架 供货运输 买家退回 调拨 申请中 原表行'],
  ['snapshot','库存快照 CNY','店铺 SKU 品名 在库 在途 申请中 货值单价 在库货值 在途货值 申请中货值 总货值 待上架 买家退回 采集时间'],
];

export async function ledgerWorkbook(data:Ledger,context:Context){
  if(data.reportVersion!==context.ver||!data.periods.length)throw Error('请刷新账本后重新导出');
  const book=await workbook();
  function sheet(name:string,labels:string,rows:unknown[][]){
    if(!rows.length)return;
    const headers=labels.split(' ');
    // Only primitive values enter Excel cells. Keep identifiers as text.
    const table=addSheet(book,name,headers,rows.map(row=>headers.map((key,i)=>{
      const v=row[i];
      if(typeof v!=='string'&&typeof v!=='number')return null;
      return /SKU|ID|号$|条码/.test(key)?String(v):v;
    })));
    if(headers.includes('毛利率'))table.getColumn(headers.indexOf('毛利率')+1).numFmt='0.00%';
  }
  sheet('周汇总 RUB','版本 周开始 周结束 销售截至 订单数 销量 实际销售额 结算销售额 净支出 结算毛利润 毛利率 平均汇率 顾客退货 取消或拒收 推广费 展示 点击 加购 广告订单 广告销售额 广告截至',
    data.periods.map(p=>[context.ver,p.start,p.end,p.coverage,p.orders,p.units,p.sales,p.rev,p.expenses?.net,
      p.profit,p.rev===0?null:p.margin,p.quoteMean,p.customer,p.refused,p.ad?.a,p.ad?.views,p.ad?.clicks,p.ad?.carts,p.ad?.orders,p.ad?.adSales,p.ad?.until]));
  for(const [key,name,labels] of details){
    const rows=data.periods.flatMap(p=>{
      const lines=key==='snapshot'?p.stock?.lines:p[key];
      if(!Array.isArray(lines))return [];
      return lines.filter(Array.isArray).map(row=>key==='snapshot'
        ?[p.start,p.end,...row,p.stock?.collected?.[row[0]]||p.stock?.stamp]
        :[p.start,p.end,...row]);
    });
    sheet(name,'周开始 周结束 '+labels,rows);
  }
  sheet('未分配退货','店铺 退货ID SKU 状态 核对结果',data.unresolved||[]);
  sheet('已取消订单','店铺 日期 SKU 行号 金额',context.cancelled?.map(r=>[r.s,r.d,r.k,r.i,r.a])||[]);
  sheet('每日汇率','公布日 RUB/CNY',Object.entries(context.rates||{}).sort());
  return new Blob([new Uint8Array(await book.xlsx.writeBuffer())],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
