type SkeletonProps = {label?:string};
type TableProps = SkeletonProps & {columns:number; rows:number; hasCheckbox?:boolean};
type PanelProps = SkeletonProps & {lines?:number; cards?:number};

export function TableSkeleton({columns,rows,hasCheckbox=false,label='正在读取表格'}:TableProps) {
  const id=hasCheckbox?1:0;
  return <div className="wb-skeleton wb-skeleton-table" role="status" aria-label={label}>
    {Array.from({length:rows+1},(_,row)=>
      <div className="wb-skeleton-row" key={row} aria-hidden="true">
        {Array.from({length:columns},(_,col)=>{
          if(hasCheckbox&&col===0)return <span className="wb-skeleton-check" key={col}><i/></span>;
          const width=42+((col*17+row*13)%44)+'%';
          return <span className={col===id?'wb-skeleton-id':undefined} key={col}>
            <i style={{width}}/>{col===id&&row>0&&<i/>}
          </span>;
        })}
      </div>)}
  </div>;
}

export function PanelSkeleton({lines=3,cards=0,label='正在加载面板'}:PanelProps) {
  return <div className="wb-skeleton wb-skeleton-panel" role="status" aria-label={label}>
    {cards>0&&<div className="wb-skeleton-cards" aria-hidden="true">
      {Array.from({length:cards},(_,i)=><span key={i}><i/><i/></span>)}
    </div>}
    {Array.from({length:lines},(_,i)=><i key={i} aria-hidden="true" style={{width:[58,91,76,42][i%4]+'%'}}/>)}
  </div>;
}
