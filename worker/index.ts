import {gate} from "./login";
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import {isAnonymousDocument,privateVisitResponse} from "../lib/visit-navigation";
import {recordVisit} from "../lib/visit-log-store";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const path=new URL(request.url).pathname;
    const checked=await gate(request,env as Parameters<typeof gate>[1]);
    if(checked instanceof Response){
      if(env.DB&&checked.status===303&&isAnonymousDocument(request)){
        ctx.waitUntil(recordVisit(env.DB,{eventId:crypto.randomUUID(),module:'entry',user:null}).catch(()=>{}));
      }
      return checked;
    }
    request=checked;
    if(path.startsWith('/api/')){
      const allow=request.method==='GET'
        ? ['/api/price-updates','/api/fbo-supplies','/api/plans/status','/api/ads','/api/returns','/api/prices','/api/ledger-sync','/api/dashboard','/api/report','/api/report/audit','/api/sku-costs','/api/sku-categories','/api/page-visits','/api/settings','/api/access-log','/api/account-permissions'].includes(path)
        : request.method==='POST' && ((path==='/api/report' && ['/admin/stores','/fx/apply'].includes(new URL(request.url).searchParams.get('path')||'')) || ['/api/settings','/api/sku-costs','/api/sku-categories','/api/account-permissions','/api/ledger-sync','/api/python-sync','/api/page-visits'].includes(path));
      const tools=['/api/price-updates','/api/prices','/api/fbo-supplies','/api/inactivity','/api/order-finance','/api/plans/status','/api/ads','/api/plans','/api/stopped'];
      const localWrite=request.method==='POST'&&tools.includes(path)&&request.headers.get('origin')===new URL(request.url).origin&&request.headers.get('content-type')?.startsWith('application/json')&&request.headers.get('x-workbench-email')?.toLowerCase()===(env as typeof env & {LEDGER_OWNER_EMAIL?:string}).LEDGER_OWNER_EMAIL?.toLowerCase()&&!!(env as typeof env & {LEDGER_OWNER_EMAIL?:string}).LEDGER_OWNER_EMAIL;
      const clock=path==='/api/price-clock'&&request.method==='POST'&&!request.headers.has('origin')&&!request.headers.has('oai-authenticated-user-id')&&!request.headers.has('oai-authenticated-user-email')&&request.headers.get('content-type')==='application/json';
      if(!allow&&!localWrite&&!clock)return Response.json({error:'云端账本为只读，请在本机更新'},{status:403});
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    const response=await runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
    if(!path.startsWith('/api/')&&!privateVisitResponse(new URL(request.url).pathname))return response;
    const headers=new Headers(response.headers);
    headers.set('Cache-Control','private, no-store');
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
  },
};

export default worker;
