import type { Rule } from './model';

export const DAY = 86400000;
export const moscowDay = (at = new Date()) => new Date(at.getTime() + 10800000).toISOString().slice(0, 10);
export const shiftDay = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export type Observation = { offer: string; cluster: string; min: number | null; first: string; last: string; samples: number };
export type DailySnapshot = { date: string; items: Observation[] };
export type PlanState='arranged'|'shipped'|'received'|'cancelled';
export type Plan = { id: string; version: number; storeId: string; storeName: string; offer: string; skus?: string[]; cluster: string; quantity: number; received: number; eta: string; status: PlanState; note: string; externalBatch?:string; source?:'fbo'|'stock'; inboundKind?:InboundKind; ignored?:boolean; deductionRevision?:number; createdAt: string; updatedAt: string;
  statusKey?:string; statusMode?:'manual'|'auto'; statusRevision?:number; syncedStatus?:PlanState|null;
  baseStatus?:PlanState; statusStoreClientId?:string; fboOrderId?:string; fboOrderNumber?:string; fboSupplyId?:string; linkedLocalPlanId?:string; sourceUnavailable?:boolean;
};
export type InboundKind='transit'|'requested';
export const inboundKind=(p:Plan):InboundKind=>p.statusMode!=='manual'&&p.inboundKind?p.inboundKind:p.status==='shipped'?'transit':'requested';
export const pending = (p: Plan) => !p.sourceUnavailable&&(p.status === 'arranged' || p.status === 'shipped') ? Math.max(0, p.quantity - p.received) : 0;

// Aggregate warehouse rows before taking the minimum across observations.
// A missing/unknown warehouse value poisons that day's observation rather than becoming zero.
export function mergeSnapshot(previous: DailySnapshot | null, snapshot: { at: string; items: {offer:string;cluster:string;available:number|null}[] }): DailySnapshot {
  const date = moscowDay(new Date(snapshot.at));
  const current = new Map<string, Observation>();
  for (const r of snapshot.items) {
    const key = JSON.stringify([r.offer, r.cluster]);
    const old = current.get(key);
    const value = typeof r.available === 'number' && Number.isFinite(r.available) && r.available >= 0 ? r.available : null;
    current.set(key, { offer: r.offer, cluster: r.cluster, min: old ? old.min === null || value === null ? null : old.min + value : value, first: snapshot.at, last: snapshot.at, samples: 1 });
  }
  if (previous?.date === date) for (const old of previous.items) {
    const key = JSON.stringify([old.offer, old.cluster]);
    const next = current.get(key);
    if (!next) { current.set(key, { ...old, min: null, last: snapshot.at, samples: old.samples + 1 }); continue; }
    if (snapshot.at <= old.last) { current.set(key, old); continue; }
    current.set(key, { ...next, first: old.first, samples: old.samples + 1, min: old.min === null || next.min === null ? null : Math.min(old.min, next.min) });
  }
  return { date, items: [...current.values()] };
}

export function estimateDemand(input: { recent: number | null; comparison: number | null; days: number; basis: string; direction: string; snapshots: { date: string; observation: Observation }[]; sales: {date: string; quantity: number}[]; start: string; end: string; enabled: boolean }) {
  const { recent, comparison, days, basis, direction } = input;
  const raw = recent === null ? null : recent / days;
  const observations = input.snapshots.filter(s => s.date >= input.start && s.date < input.end && s.observation.min !== null);
  const zeroDays = observations.filter(s => s.observation.min === 0).length;
  const qualified = observations.filter(s => s.observation.samples >= 2 && Date.parse(s.observation.last) - Date.parse(s.observation.first) >= 6 * 3600000);
  const inStock = qualified.filter(s => s.observation.min! > 0);
  const dates = new Set(inStock.map(s => s.date));
  const eligibleSales = input.sales.filter(s => dates.has(s.date)).reduce((n, s) => n + s.quantity, 0);
  let adjusted = raw, applied = false, capped = false;
  let reason = '未发现已观测的断货日，沿用周期日均';
  if (basis === 'comparison') reason = '使用同期销量；历史同期没有库存快照，不做断货修正';
  else if (!input.enabled) reason = '断货修正已关闭';
  else if (direction !== 'from') reason = '收货区域需求不等于本集群库存消耗，未做断货修正';
  else if (raw === null) reason = '近期销量未取得';
  else if (inStock.length < 7 || qualified.length < Math.ceil(days * 0.7)) reason = '样本积累中：需至少 7 个有货采样日、70% 周期覆盖，每日跨 6 小时至少 2 次采样';
  else if (zeroDays && raw > 0) {
    const candidate = Math.max(raw, eligibleSales / inStock.length);
    adjusted = Math.min(raw * 2, candidate); applied = adjusted > raw; capped = candidate > raw * 2;
    reason = applied ? '按有货采样日销量修正，仅提高、不降低日销；最高为原日销 2 倍' : '有货采样日未显示更高需求，沿用周期日均';
  } else if (raw === 0 && zeroDays) reason = '缺货且没有可用销量，无法据此估计潜在需求';
  const daily = basis === 'comparison' ? comparison === null ? null : comparison / days : basis === 'max' ? adjusted === null || comparison === null ? null : Math.max(adjusted, comparison / days) : adjusted;
  const confidence = daily === null || zeroDays > 0 && !applied && basis !== 'comparison' || qualified.length < Math.ceil(days * 0.7) ? 'low' : 'medium';
  return { daily, rawDaily: raw, adjustedDaily: adjusted, confidence, reason, corrected: applied, capped, observedDays: observations.length, qualifiedDays: qualified.length, inStockDays: inStock.length, zeroDays };
}

// Only windows used by the selected forecast may invalidate it.
export function forecastSources(basis:string) {
  return {recent:basis!=='comparison',comparison:basis!=='recent'};
}
export function forecastIssue(basis:string,source:{
  stale:boolean; inventory:boolean; recent:boolean; comparison:boolean;
}){
  const needs=forecastSources(basis);
  if(!source.inventory)return '库存缺失或同步失败';
  if(source.stale)return '库存快照已过期';
  if(needs.recent&&!source.recent)return '近期销量不完整';
  if(needs.comparison&&!source.comparison)return '同期销量不完整';
  return '';
}

export const deduction=(p:Plan)=>p.ignored?0:pending(p);
export function inboundTotals(plans:Plan[]){
  let transitPending=0,requestedPending=0,transitDeducted=0,requestedDeducted=0;
  for(const p of plans){
    const remaining=pending(p);
    if(inboundKind(p)==='transit'){
      transitPending+=remaining;
      if(!p.ignored)transitDeducted+=remaining;
    }else{
      requestedPending+=remaining;
      if(!p.ignored)requestedDeducted+=remaining;
    }
  }
  return {transitPending,requestedPending,transitDeducted,requestedDeducted,plannedInbound:transitDeducted+requestedDeducted};
}

export function projectInventory(stock: number | null, daily: number | null, rule: Rule, plans: Plan[], reliable: boolean, today = moscowDay()) {
  const active = plans.filter(p => deduction(p) > 0);
  const inbound=inboundTotals(plans);
  const overdue = active.filter(p => p.eta && p.eta < today).reduce((n, p) => n + pending(p), 0);
  const end = shiftDay(today, rule.target);
  const eligible = active.filter(p => p.eta >= today && p.eta <= end);
  const datedInbound = eligible.reduce((n, p) => n + pending(p), 0);
  const position = stock === null ? null : stock + inbound.plannedInbound;
  const coverage = stock === null || daily === null || daily <= 0 ? null : stock / daily;
  const timeline: { date: string; day: number; incoming: number; balance: number; beforeArrival: number }[] = [];
  if (stock === null || daily === null || !reliable) return { ...inbound, daily, coverage, position, quantity: null, status: 'unknown', datedInbound, overdue, firstShortage: null, leadBalance: null, beforeLeadGap: null, timeline };
  let balance = stock, firstShortage: string | null = null, minBeforeLead = stock, leadBalance = stock;
  for (let i = 0; i <= rule.target; i++) {
    const date = shiftDay(today, i), incoming = eligible.filter(p => p.eta === date).reduce((n, p) => n + pending(p), 0);
    // ETA is end-of-day. Negative balance is cumulative uncovered demand, not literal negative physical stock.
    const beforeArrival = balance - (i ? daily : 0);
    if (beforeArrival < 0 && !firstShortage) firstShortage = date;
    if (i <= rule.lead) minBeforeLead = Math.min(minBeforeLead, beforeArrival);
    balance = beforeArrival + incoming;
    if (i === rule.lead) leadBalance = balance;
    timeline.push({ date, day: i, incoming, balance, beforeArrival });
  }
  const reorder = daily > 0 && (leadBalance <= daily * rule.safety || firstShortage !== null);
  // ETAs describe when a shortage may occur, never whether to buy the same stock twice.
  const quantity = reorder ? Math.max(0, Math.ceil(daily * rule.target - stock - inbound.plannedInbound)) : 0;
  const beforeLeadGap = Math.max(0, Math.ceil(-minBeforeLead));
  const status = daily === 0 ? 'quiet' : stock === 0 ? 'out' : beforeLeadGap > 0 ? 'urgent' : reorder ? 'low' : 'healthy';
  return { ...inbound, daily, coverage, position, quantity, status, datedInbound, overdue, firstShortage, leadBalance, beforeLeadGap, timeline };
}

export function validatePlan(input: Pick<Plan,'id'|'offer'|'cluster'|'quantity'|'received'|'eta'|'note'|'storeName'|'storeId'> & {status:string;version?:number}, previous: Plan | null, now = new Date()): Plan {
  const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
  if (!text(input.id, 80) || !/^[a-zA-Z0-9-]+$/.test(input.id) || !text(input.storeId, 100) || !text(input.offer, 200) || !text(input.cluster, 200) || input.cluster === '未映射集群') throw new Error('请选择店铺、已映射集群和货号');
  if (![input.quantity, input.received].every(n => Number.isInteger(n) && n >= 0 && n <= 1000000) || input.quantity < 1 || input.received > input.quantity) throw new Error('计划数量须为 1–1000000 的整数，已入库数量不能超过计划数量');
  if (!['arranged', 'shipped', 'received', 'cancelled'].includes(input.status)) throw new Error('计划状态无效');
  if (input.status === 'received' && input.received !== input.quantity || input.received === input.quantity && input.status !== 'received') throw new Error('全部入库时请选择“已入库”，并填写完整入库数量');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.eta) || !Number.isFinite(Date.parse(input.eta)) || new Date(input.eta).toISOString().slice(0,10) !== input.eta) throw new Error('请填写有效的预计到货日期');
  if ((!previous && input.eta < moscowDay(now)) || input.eta > shiftDay(moscowDay(now), 365)) throw new Error('新计划到货日期须在今天起 365 天内；逾期计划请更新到货日期');
  if (typeof input.note !== 'string' || input.note.length > 300) throw new Error('备注最多 300 个字符');
  if (previous && (previous.storeId !== input.storeId || previous.offer !== input.offer || previous.cluster !== input.cluster)) throw new Error('已保存计划的店铺、集群和货号不能更换，请取消后新建');
  if (previous && ['received','cancelled'].includes(previous.status)) throw new Error('已结束的计划不可修改，请新建计划');
  if (previous && input.received < previous.received) throw new Error('累计已入库数量不能减少');
  return { id: input.id, version: (previous?.version || 0) + 1, storeId: input.storeId, storeName: input.storeName, offer: input.offer.trim(), cluster: input.cluster.trim(), quantity: input.quantity, received: input.received, eta: input.eta, status: input.status as PlanState, note: input.note.trim(), ...(previous?.externalBatch?{externalBatch:previous.externalBatch}:{}), createdAt: previous?.createdAt || now.toISOString(), updatedAt: now.toISOString() };
}
