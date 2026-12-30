// Group calls by operation. Report UUIDs and query strings are never metric labels.
export function performanceOperation(path:string){
  const route=path.split('?')[0];
  if(route==='/api/client/token'||route==='/api/client/statistics/json'||route.includes('/generate')){
    return {endpoint:'performance:'+route,mode:'once' as const};
  }
  if(/^\/api\/client\/campaign\/\d+\/(activate|deactivate)$/.test(route)){
    return {endpoint:'performance:/api/client/campaign/{id}/'+route.split('/').pop(),mode:'once' as const};
  }
  const status=/^\/api\/client\/statistics\/[^/]+$/.test(route)&&route!=='/api/client/statistics/report';
  return {endpoint:'performance:'+(status?'/api/client/statistics/{report}':route),mode:'read' as const};
}

export function nextAdCheck(pendingChecks:number,now=Date.now()){
  return now+15000*Math.min(4,Math.max(1,pendingChecks));
}
