import type {Workbook} from 'exceljs';
import {clusterLabel} from './cluster-label.ts';

type Line={storeId:string;store:string;offer:string;cluster:string;scope?:string;orderQuantity:number};
const priority=['莫斯科','圣彼得堡','沃罗涅日','罗斯托夫','乌法'];
function rank(raw:string){const i=priority.indexOf(clusterLabel(raw));return i<0?priority.length:i;}

function sheetName(book:Workbook,store:string){
  const reserved=['补货明细','使用说明','history'];
  const base=store.replace(/[\\/:*?\[\]]/g,' ').trim().replace(/^'+|'+$/g,'')||'店铺';
  const used=new Set([...reserved,...book.worksheets.map(s=>s.name)].map(s=>s.toLowerCase()));
  let suffix='';
  for(let n=1;;n++){
    const name=base.slice(0,31-suffix.length)+suffix;
    if(!used.has(name.toLowerCase()))return name;
    suffix=' ('+(n+1)+')';
  }
}

export function addOrderMatrices(book:Workbook,lines:Line[]){
  const stores=new Map<string,Line[]>();
  for(const row of lines){
    if(!stores.has(row.storeId))stores.set(row.storeId,[]);
    stores.get(row.storeId)!.push(row);
  }
  for(const group of stores.values()){
    const offers=new Map<string,Map<string,number>>();
    const keys=new Set<string>();
    for(const row of group){
      const key=row.scope==='store'?'待分配':row.cluster;
      keys.add(key);
      if(!offers.has(row.offer))offers.set(row.offer,new Map());
      const parts=offers.get(row.offer)!;
      parts.set(key,(parts.get(key)||0)+row.orderQuantity);
    }
    const columns=[...keys].sort((a,b)=>rank(a)-rank(b)||clusterLabel(a).localeCompare(clusterLabel(b),'zh-CN'));
    const sheet=book.addWorksheet(sheetName(book,group[0].store),{views:[{state:'frozen',xSplit:2,ySplit:2}]});
    sheet.getCell('A1').value='ozon：'+group[0].store;
    sheet.getCell('A2').value='货号';
    sheet.getCell('B2').value='数量';
    sheet.getColumn(1).width=30;sheet.getColumn(2).width=12;
    columns.forEach((c,i)=>{
      sheet.mergeCells(1,i+3,2,i+3);
      sheet.getCell(1,i+3).value=clusterLabel(c);
      sheet.getColumn(i+3).width=Math.max(15,clusterLabel(c).length*2+3);
    });
    const last=sheet.getColumn(columns.length+2).letter;
    const totals=columns.map(()=>0);
    let row=3;
    for(const [offer,parts] of offers){
      sheet.getCell(row,1).value=offer;
      sheet.getCell(row,1).numFmt='@';
      const values=columns.map((c,i)=>{
        const n=parts.get(c)||0;totals[i]+=n;
        sheet.getCell(row,i+3).value=n;
        return n;
      });
      sheet.getCell(row,2).value={formula:'SUM(C'+row+':'+last+row+')',result:values.reduce((a,b)=>a+b,0)};
      row++;
    }
    sheet.getCell(row,1).value='合计';
    [totals.reduce((a,b)=>a+b,0),...totals].forEach((total,i)=>{
      const letter=sheet.getColumn(i+2).letter;
      sheet.getCell(row,i+2).value={formula:'SUM('+letter+'3:'+letter+(row-1)+')',result:total};
    });
    for(let r=1;r<=row;r++){
      sheet.getRow(r).height=21;
      for(let c=1;c<=columns.length+2;c++){
        const cell=sheet.getCell(r,c);
        const edge={style:'thin' as const,color:{argb:'FF404040'}};
        cell.border={top:edge,bottom:edge,left:edge,right:edge};
        cell.alignment={vertical:'middle',horizontal:'center'};
        cell.font={name:'Microsoft YaHei',size:11,bold:r===row};
        const color=r<=2?'FFE5F4FB':r===row?'FFFFF3C5':c===1?'FFE7EFFB':null;
        if(color)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:color}};
      }
    }
  }
}
