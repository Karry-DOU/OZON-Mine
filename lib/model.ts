export type Rule = { lead: number; safety: number; target: number; includeTransit: boolean };
export type Settings = { days: number; comparison: string; customStart: string; basis: string; direction: string; refresh: number; correction: boolean; rule: Rule; clusters: Record<string, Rule> };
export const defaults: Settings = { days: 28, comparison: 'year', customStart: '', basis: 'recent', direction: 'to', refresh: 1800, correction: true, rule: { lead: 14, safety: 7, target: 35, includeTransit: false }, clusters: {} };
export const dayMs = 86400000;
export function windows(settings: Settings, now = new Date()) {
  const today = new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10);
  const end = new Date(today + 'T00:00:00+03:00');
  const start = new Date(end.getTime() - settings.days * dayMs);
  let comparisonStart: Date;
  if (settings.comparison === 'custom') comparisonStart = new Date(settings.customStart + 'T00:00:00+03:00');
  else if (settings.comparison === 'previous') comparisonStart = new Date(start.getTime() - settings.days * dayMs);
  else {
    const local = new Date(start.getTime() + 3 * 3600000);
    const y = local.getUTCFullYear() - 1, m = local.getUTCMonth(), d = local.getUTCDate();
    comparisonStart = new Date(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())) - 3 * 3600000);
  }
  return { recent: { start: start.toISOString(), end: end.toISOString() }, comparison: { start: comparisonStart.toISOString(), end: new Date(comparisonStart.getTime() + settings.days * dayMs).toISOString() } };
}
export function calculate(stock: number | null, transit: number | null, recent: number | null, comparison: number | null, days: number, basis: string, rule: Rule, reliable = true) {
  const daily = basis === 'comparison' ? (comparison === null ? null : comparison / days) : basis === 'max' ? (recent === null || comparison === null ? null : Math.max(recent, comparison) / days) : (recent === null ? null : recent / days);
  const coverage = stock === null || daily === null || daily <= 0 ? null : stock / daily;
  const position = stock === null || (rule.includeTransit && transit === null) ? null : stock + (rule.includeTransit ? transit! : 0);
  const valid = reliable && daily !== null && position !== null;
  const reorder = valid && daily! > 0 && position! <= daily! * (rule.lead + rule.safety);
  const quantity = reorder ? Math.max(0, Math.ceil(daily! * Math.max(rule.target, rule.lead + rule.safety) - position!)) : valid ? 0 : null;
  const status = !valid ? 'unknown' : daily === 0 ? 'quiet' : stock === 0 ? 'out' : coverage! <= rule.lead ? 'urgent' : reorder ? 'low' : 'healthy';
  return { daily, coverage, quantity, status, position };
}
export function validateSettings(input: Partial<Settings>): Settings {
  const s = { ...defaults, ...input, refresh:1800 };
  if(typeof s.correction!=='boolean') throw new Error('断货修正开关无效');
  if (![7,14,28].includes(s.days) || !['year','previous','custom'].includes(s.comparison) || !['recent','comparison','max'].includes(s.basis) || !['to','from'].includes(s.direction)) throw new Error('策略参数无效');
  if (s.comparison === 'custom' && !/^\d{4}-\d{2}-\d{2}$/.test(s.customStart)) throw new Error('请选择同期起始日期');
  const check = (r: Rule) => {
    if (!r || ![r.lead,r.safety,r.target].every(v => Number.isInteger(v) && v >= 0 && v <= 365) || r.target < r.lead + r.safety || typeof r.includeTransit !== 'boolean') throw new Error('目标天数必须不小于到货天数 + 安全天数（0–365）');
  };
  check(s.rule); Object.values(s.clusters || {}).forEach(r => check(r as Rule));
  if (new Date(windows(s).comparison.end).getTime() > Date.now()) throw new Error('同期窗口必须为已结束的历史日期');
  return s;
}
