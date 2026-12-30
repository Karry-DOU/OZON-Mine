'use client';
import type {InventoryRow} from '../lib/inventory-types';
import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Rule, Settings } from '../lib/model';
import { FilterSelect } from './filter-select';
import { FilterDate } from './filter-date';
import { LiquidButton } from './liquid-controls';
import { DeliverySettings } from './delivery-settings';
import { clusterLabel } from '../lib/cluster-label';

function RuleFields({ value, onChange }: { value: Rule; onChange: (r: Rule) => void }) {
  return (
    <div className="rule-fields">
      {([
        ['lead', '到货天数'],
        ['safety', '安全天数'],
        ['target', '目标天数'],
      ] as const).map(([key, label]) => (
        <label key={key}>
          {label}
          <input
            type="number"
            min="0"
            max="365"
            value={value[key]}
            onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
          />
        </label>
      ))}
      <p className="muted-text full">在途抵扣由补货计划的预计到货日期决定，Ozon 无日期在途不抵扣。</p>
    </div>
  );
}

export function StrategyPage({
  settings,
  updatedAt,
  rows,
  loggedIn,
  reload,
  save,
}: {
  settings: Settings;
  updatedAt?: string | null;
  rows: InventoryRow[];
  loggedIn: boolean;
  reload: () => Promise<unknown>;
  save: (draft: Settings, version: string | null | undefined) => Promise<void>;
}) {
  // Background refreshes must not advance the version of a draft being edited.
  const [draftVersion, setDraftVersion] = useState(updatedAt);
  const [draft, setDraft] = useState(() => structuredClone(settings));
  const [pending, setPending] = useState(false);
  const changed = JSON.stringify(draft) !== JSON.stringify(settings);
  const keys = useMemo(
    () =>
      Array.from(
        new Set<string>([
          ...rows.map((r) => r.cluster).filter(Boolean),
          ...rows.filter((r) => r.storeId && r.cluster).map((r) => r.storeId + '|' + r.cluster),
        ]),
      ),
    [rows],
  );
  function label(key: string) {
    const i = key.indexOf('|');
    if (i < 0) return clusterLabel(key);
    const id = key.slice(0, i);
    return (rows.find((r) => String(r.storeId) === id)?.store || id) + ' · ' + clusterLabel(key.slice(i + 1));
  }
  async function commit() {
    if (pending || !changed) return;
    setPending(true);
    try {
      await save(draft, draftVersion);
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="strategy-page strategy-panel" aria-label="补货策略" aria-busy={pending}>
      <div className="strategy-body">
        <div className="strategy-heading">
          <h3>销量与预测</h3>
          {loggedIn && <DeliverySettings reload={reload} />}
        </div>
        <div className="form-grid">
          <label>
            近期销量窗口
            <FilterSelect
              value={draft.days}
              onValueChange={(nextValue) => setDraft({ ...draft, days: Number(nextValue) })}
            >
              {[7, 14, 28].map((n) => (
                <option key={n} value={n}>
                  近 {n} 个完整自然日
                </option>
              ))}
            </FilterSelect>
          </label>
          <label>
            同期方式
            <FilterSelect
              value={draft.comparison}
              onValueChange={(nextValue) => setDraft({ ...draft, comparison: nextValue })}
            >
              <option value="year">去年同日起的等长窗口</option>
              <option value="previous">上一周期（环比）</option>
              <option value="custom">自定义同期起始日期</option>
            </FilterSelect>
          </label>
          {draft.comparison === 'custom' && (
            <label>
              同期起始日期
              <FilterDate
                label="同期开始日"
                value={draft.customStart}
                onValueChange={(nextValue) => setDraft({ ...draft, customStart: nextValue })}
              />
            </label>
          )}
          <label>
            补货预测依据
            <FilterSelect
              aria-label="补货预测依据"
              value={draft.basis}
              onValueChange={(v) => setDraft({ ...draft, basis: v })}
            >
              <option value="recent">近期日均销量</option>
              <option value="comparison">同期日均销量</option>
              <option value="max">近期与同期较高值</option>
            </FilterSelect>
          </label>
          <label>
            销量集群归属
            <FilterSelect
              aria-label="销量集群归属"
              value={draft.direction}
              onValueChange={(v) => setDraft({ ...draft, direction: v })}
            >
              <option value="to">收货集群（区域需求）</option>
              <option value="from">发货集群（库存消耗）</option>
            </FilterSelect>
          </label>
          <label>
            自动同步间隔
            <input readOnly value="30 分钟" />
          </label>
          <label className="checkbox full">
            <input
              type="checkbox"
              checked={draft.correction !== false}
              onChange={(e) => setDraft({ ...draft, correction: e.target.checked })}
            />
            启用有货采样日修正（仅发货集群；最高 2 倍，样本不足不修正）
          </label>
        </div>
        <h3 className="form-section-title">默认补货规则</h3>
        <RuleFields value={draft.rule} onChange={(r) => setDraft({ ...draft, rule: r })} />
        <details className="strategy-help">
          <summary>查看计算说明</summary>
          <div className="formula">
            按日期逐日预测库存；预计常规到货日低于安全库存或目标期内出现缺口时提示补货。
            <br />
            数量覆盖常规到货日至目标期的最大需求缺口，并保留安全天数。逾期和目标期外计划不抵扣。
          </div>
        </details>
        <h3 className="form-section-title">
          分集群覆盖规则 <small>未设置的集群沿用默认规则</small>
        </h3>
        {Object.entries(draft.clusters).map(([key, r]) => (
          <div className="cluster-rule" key={key}>
            <div>
              <b>{label(key)}</b>
              <button
                onClick={() => {
                  const c = { ...draft.clusters };
                  delete c[key];
                  setDraft({ ...draft, clusters: c });
                }}
                aria-label="删除集群规则"
              >
                <Trash2 size={15} />
              </button>
            </div>
            <RuleFields
              value={r}
              onChange={(rule) => setDraft({ ...draft, clusters: { ...draft.clusters, [key]: rule } })}
            />
          </div>
        ))}
        <FilterSelect
          aria-label="添加分集群规则"
          value=""
          onValueChange={(v) => {
            if (v) setDraft({ ...draft, clusters: { ...draft.clusters, [v]: { ...draft.rule } } });
          }}
        >
          <option value="">＋ 选择集群添加专属规则</option>
          {keys
            .filter((c) => !draft.clusters[c])
            .map((c) => (
              <option key={c} value={c}>
                {label(c)}
              </option>
            ))}
        </FilterSelect>
        <p className="muted-text">
          库存或销量缺失、同步过期、集群未匹配时，建议补货显示“待核实”。目标天数须 ≥ 到货天数 + 安全天数。
        </p>
      </div>
      <div className="modal-actions">
        <LiquidButton
          className="button"
          disabled={pending || !changed}
          onClick={() => {setDraft(structuredClone(settings)); setDraftVersion(updatedAt);}}
        >
          撤销修改
        </LiquidButton>
        <LiquidButton className="button primary" disabled={pending || !changed} onClick={commit}>
          {pending ? '正在保存…' : '保存并重新计算'}
        </LiquidButton>
      </div>
    </section>
  );
}
