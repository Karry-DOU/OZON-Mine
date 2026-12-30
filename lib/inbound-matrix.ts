import type {Workbook,Worksheet,Cell} from 'exceljs';

export const inboundClusters=['莫斯科','圣彼得堡','沃罗涅日','罗斯托夫','乌法'];
export type MatrixContext={store:{id:string;name:string};eta:string;status:string};
export function addInboundMatrix(book:Workbook,store:string){
  const sheet=book.addWorksheet('补货计划',{views:[{state:'frozen',xSplit:3,ySplit:2,showGridLines:false}]});
  sheet.columns=[12,30,13,17,17,17,17,15].map(width=>({width}));
  sheet.mergeCells('A1:A2');sheet.getCell('A1').value='备注';
  sheet.getCell('B1').value='ozon：'+store;
  sheet.getCell('B2').value='货号';sheet.getCell('C2').value='数量';
  inboundClusters.forEach((name,i)=>{sheet.mergeCells(1,4+i,2,4+i);sheet.getCell(1,4+i).value=name;});
  for(let r=3;r<=12;r++){
    sheet.getCell(r,2).numFmt='@';
    sheet.getCell(r,3).value={formula:'SUM(D'+r+':H'+r+')',result:0};
  }
  sheet.getCell('B13').value='合计';sheet.getCell('B14').value='送仓编号';
  for(let c=3;c<=8;c++){
    const l=sheet.getColumn(c).letter;
    sheet.getCell(13,c).value={formula:'SUM('+l+'3:'+l+'12)',result:0};
    if(c>3)sheet.getCell(14,c).numFmt='@';
  }
  for(let r=1;r<=14;r++){
    sheet.getRow(r).height=19;
    for(let c=1;c<=8;c++){
      const cell=sheet.getCell(r,c);
      const edge={style:'thin' as const,color:{argb:'FF303030'}};
      cell.border={top:edge,bottom:edge,left:edge,right:edge};
      cell.font={name:'Microsoft YaHei',size:11};
      cell.alignment={vertical:'middle',horizontal:'center'};
      const color=c===8&&r<=13?(r<=2?'FFF0EFCB':'FFFFF2C5'):r<=2?'FFE5F4FB':c===2&&r<=12?'FFE5EEFC':'FFFFFFFF';
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:color}};
    }
  }
  return sheet;
}
function qty(cell:Cell){
  const v=cell.value;
  if(v==null||v==='')return 0;
  if(!(typeof v==='number'||(typeof v==='string'&&/^\d+$/.test(v.trim())))||!Number.isSafeInteger(Number(v))||Number(v)<0)
    throw Error(cell.address+' 数量须为非负整数');
  return Number(v);
}
function checkTotal(cell:Cell,sum:number){
  // Excel formula caches may be stale. Import the independently summed allocations.
  if(cell.formula||cell.value==null||cell.value==='')return;
  if(qty(cell)!==sum)throw Error(cell.address+' 数量与分配合计不符，应为 '+sum);
}
export function matrixRows(sheet:Worksheet,context?:MatrixContext):unknown[][]{
  if(!context?.store||!context.eta)throw Error('请选择模板对应店铺及预计到货日，再预览导入');
  const {store,eta,status}=context;
  const name=String(sheet.getCell('B1').value??'').replace(/^\s*ozon\s*[:：]\s*/i,'').trim();
  if(name!==store.name&&name!==store.id)throw Error('模板店铺与所选店铺不符：'+name);
  if(sheet.getCell('B2').value!=='货号'||sheet.getCell('C2').value!=='数量')throw Error('第二行须包含货号和数量');
  const width=sheet.actualColumnCount===0?0:sheet.columnCount;
  if(width<4||width>200||sheet.rowCount>2500)throw Error('模板缺少集群或表格范围过大');
  const labels:string[]=[],totals:number[]=[];
  for(let c=4;c<=width;c++){
    const name=sheet.getCell(1,c).value;
    if(typeof name!=='string'||!name.trim()||labels.includes(name.trim()))throw Error('第 '+c+' 列集群名为空或重复');
    labels.push(name.trim());totals.push(0);
  }
  let footer=3;
  while(footer<=sheet.rowCount&&sheet.getCell(footer,2).value!=='合计')footer++;
  if(footer>=sheet.rowCount||sheet.getCell(footer+1,2).value!=='送仓编号')throw Error('请保留底部「合计」「送仓编号」两行');
  for(let i=footer+2;i<=sheet.rowCount;i++)if(sheet.getRow(i).actualCellCount)throw Error('送仓编号之后还有数据，请将货号移到合计行上方');
  const rows:unknown[][]=[];
  for(let r=3;r<footer;r++){
    const offer=sheet.getCell(r,2).value,note=sheet.getCell(r,1).value;
    const values=labels.map((_,j)=>qty(sheet.getCell(r,j+4)));
    const total=values.reduce((a,b)=>a+b,0);checkTotal(sheet.getCell(r,3),total);
    if(!total){if(!offer&&!note)continue;throw Error('第 '+r+' 行已填写货号或备注，请填写集群数量');}
    if(typeof offer!=='string'||!offer.trim())throw Error('B'+r+' 货号须为文本，请保留前导零');
    if(note!=null&&typeof note!=='string'&&typeof note!=='number')throw Error('A'+r+' 备注须为文本');
    for(const [j,n] of values.entries()){
      if(!n)continue;
      const cell=sheet.getCell(footer+1,j+4),v=cell.value;
      const batch=typeof v==='string'?v.trim():typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<1e15?String(v):'';
      if(!batch)throw Error(cell.address+' 请用文本填写「'+labels[j]+'」送仓编号');
      totals[j]+=n;rows.push([batch,store.id,offer.trim(),labels[j],n,eta,status,String(note??'')]);
    }
  }
  totals.forEach((n,j)=>checkTotal(sheet.getCell(footer,j+4),n));
  checkTotal(sheet.getCell(footer,3),totals.reduce((a,b)=>a+b,0));
  if(!rows.length||rows.length>200)throw Error('每次请填写 1–200 条非零货号与集群组合');
  return rows;
}
