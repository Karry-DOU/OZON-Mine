export const settingsHref='/#accounts';

// Preserve the active settings tab in the current browser history entry.
// Switching tabs must not add extra stops to the browser's Back button.
export function syncSettingsAddress(tab:string,location:Pick<Location,'pathname'|'search'|'hash'>,history:Pick<History,'state'|'replaceState'>){
  const hash=tab==='accounts'?'#accounts':location.hash==='#accounts'?'':location.hash;
  if(hash!==location.hash)history.replaceState(history.state,'',location.pathname+location.search+hash);
}

// Only browser document navigations reach the anonymous sign-in boundary.
// Signed-in SPA visits are observed after the corresponding module is visible.
export function isAnonymousDocument(request:Request):boolean {
  const path=new URL(request.url).pathname.replace(/\/$/,'')||'/';
  if(request.method!=='GET'||(path!=='/'&&path!=='/settings/access-log'))return false;
  const h=request.headers;
  if(h.get('oai-authenticated-user-id')&&h.get('oai-authenticated-user-email'))return false;
  if(h.has('rsc')||h.has('next-router-prefetch')||h.has('next-router-segment-prefetch')||h.has('x-middleware-prefetch'))return false;
  if(/prefetch|prerender/i.test([h.get('purpose'),h.get('sec-purpose'),h.get('x-purpose'),h.get('x-moz')].join(' ')))return false;
  return h.get('sec-fetch-mode')==='navigate'&&['document','iframe','frame'].includes(h.get('sec-fetch-dest')??'')&&
    (h.get('accept')??'').includes('text/html');
}

export function privateVisitResponse(path:string):boolean {
  const route=path.replace(/\.rsc$/,'').replace(/\/$/,'');
  return route===''||route==='/settings/access-log'||route==='/api/access-log';
}
