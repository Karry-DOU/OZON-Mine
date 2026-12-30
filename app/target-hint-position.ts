export function hintTop(anchor:{top:number;bottom:number},height:number,top:number,bottom:number){
  const gap=8;
  const below=anchor.bottom+gap;
  return Math.max(top+6,below+height+6>bottom?anchor.top-height-gap:below);
}
