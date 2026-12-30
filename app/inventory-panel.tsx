'use client';
import type {DashboardData,InventoryRow} from '../lib/inventory-types';
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  Box,
  ChevronDown,
  Clock3,
  Database,
  Search,
  TriangleAlert,
  Truck,
} from 'lucide-react';
import { IssueFold } from './issue-fold';
import { FilterSelect } from './filter-select';
import { OperatingAdvice } from './operating-advice';
import { LiquidButton, MetricGlass, ScopeLens } from './liquid-controls';
import { clusterLabel } from '../lib/cluster-label';
import { canOrder } from '../lib/operations';
import { SkuCategoryFilter, type useSkuCategories } from './sku-category-context';
import SalesTrend from './sales-trend';
import { fmt, StockStatus, statuses } from './inventory-display';
import { empty, type Choice } from './workbench-scope';
import type { useInventoryFilters } from './use-inventory-filters';

const dateLabel = (s: string) => new Date(new Date(s).getTime() + 10800000).toISOString().slice(0, 10);
function Empty({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Box size={30} />
      </div>
      <h3>{title}</h3>
      <p>{detail}</p>
    </div>
  );
}
type Inventory = ReturnType<typeof useInventoryFilters>;
type Props = {
  inventory: Inventory;
  tab: string;
  data:DashboardData|null;
  loggedIn: boolean;
  constrained: boolean;
  categories: ReturnType<typeof useSkuCategories>;
  changeScope: Inventory['changeScope'];
  changeScopeFilters: (choice: Choice) => void;
  setOpsShop: (shop: string) => void;
  selectView: (tab: string) => void;
  openDetail: (row: InventoryRow, trigger?: HTMLElement | null) => void;
  setModal: (name: string) => void;
};
export function InventoryPanel({
  inventory,
  tab,
  data,
  loggedIn,
  constrained,
  categories,
  changeScope,
  changeScopeFilters,
  setOpsShop,
  selectView,
  openDetail,
  setModal,
}: Props) {
  const {
    store,
    setStore,
    cluster,
    setCluster,
    query,
    setQuery,
    status,
    setStatus,
    sort,
    setSort,
    category,
    setCategory,
    queue,
    setQueue,
    scope,
    picked,
    setPicked,
    setOrderOpen,
    rows,
    clusters,
    filtered,
    sorted,
    settings,
    selectedStores,
    total,
    alertRows,
    activeCount,
    groupStats,
    trend,
    hasRecent,
    hasComparison,
    page,
    setPage,
    pageSize,
    pageCount,
    pageRows,
  } = inventory;
  function exportCsv() {
    const cols = [
      '统计口径',
      '近期日销',
      '店铺',
      '集群',
      '货号',
      '商品名',
      '分类',
      '可售库存',
      '调拨在途',
      '近期订单件数',
      '同期订单件数',
      '预测日销',
      '可售天数',
      '建议补货',
      '状态',
      '库存同步时间',
      '可信度',
      '原始日销',
      '修正近期日销',
      '有效采样天数',
      '计划待入库',
      '有日期在途',
      '逾期未入库',
      '到货前缺口',
      '首次预计缺口日',
    ];
    const safe = (v: unknown) => {
      let s = v == null ? '' : String(v);
      if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    const content = [
      cols,
      ...sorted.map((r) => [
        scope === 'store' ? '不分集群' : '分集群',
        r.recentDaily,
        r.store,
        clusterLabel(r.cluster),
        r.offer,
        r.name,
        categories.label(r.storeId, r.offer),
        r.available,
        r.transit,
        r.recent,
        r.comparison,
        r.daily,
        r.coverage,
        r.quantity,
        statuses[r.status][0],
        r.stockAt,
        r.demand?.confidence === 'medium' ? '中等' : '低',
        r.demand?.rawDaily,
        r.demand?.adjustedDaily,
        r.demand?.qualifiedDays,
        r.plannedInbound,
        r.datedInbound,
        r.overdue,
        r.beforeLeadGap,
        r.firstShortage,
      ]),
    ]
      .map((r) => r.map(safe).join(','))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download =
      'Ozon-' +
      (scope === 'store' ? '整店' : '集群') +
      '库存-' +
      new Date().toISOString().slice(0, 10) +
      '.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <>
      <section className="filterbar dashboard-filters work-filter-surface">
        <ScopeLens scope={scope} onChange={changeScope} />
        {!loggedIn && (
          <label>
            <span>店铺</span>
            <FilterSelect
              aria-label="筛选店铺"
              value={store}
              onValueChange={(nextValue) => {
                setStore(nextValue);
                setCluster('all');
              }}
            >
              <option value="all">全部店铺</option>
              {data?.stores
                .filter((s) => s.enabled)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </FilterSelect>
          </label>
        )}
        {scope === 'cluster' && (
          <label>
            <span>集群</span>
            <FilterSelect
              aria-label="筛选集群"
              value={cluster}
              onValueChange={(nextValue) => setCluster(nextValue)}
            >
              <option value="all">全部集群</option>
              {clusters.map((c) => (
                <option key={c} value={c}>
                  {clusterLabel(c)}
                </option>
              ))}
            </FilterSelect>
          </label>
        )}
        <SkuCategoryFilter value={category} onChange={setCategory} />
        <span className="period-readout">
          <Clock3 size={15} />
          <span>近 {settings.days} 天</span>
          <span className="vs">vs</span>
          <span>
            {settings.comparison === 'year'
              ? '去年同期'
              : settings.comparison === 'previous'
                ? '上一周期'
                : '自定义同期'}
          </span>
        </span>
        <button
          className="text-button"
          onClick={() => {
            changeScopeFilters(empty);
            setCluster('all');
            setQuery('');
            setStatus('all');
            setCategory('');
          }}
        >
          重置筛选
        </button>
      </section>
      {selectedStores.some(
        (s) => !s.at || !s.salesAt || !s.comparisonAt || s.priorWindows?.length || s.stale || Object.entries(s.health||{}).some(([k,v]) => k.endsWith('Error') && !!v),
      ) && (
        <IssueFold dataIssue label="数据不全">
          <div className="notice amber-notice">
            <span>
              库存 {activeCount}/{selectedStores.length} 家；近期销量{' '}
              {selectedStores.filter((s) => s.salesAt).length}/{selectedStores.length}{' '}
              家，同期销量 {selectedStores.filter((s) => s.comparisonAt).length}/{selectedStores.length} 家。
              过期或未匹配项不估算补货量。
              {selectedStores.map((s) => {
                const issue = !s.keyConfigured ? '未配置 Seller API' : [s.health?.recentError, s.health?.comparisonError].filter(Boolean).join('，');
                return issue ? <span key={s.id}> {s.name} · {issue}</span> : null;
              })}
            </span>
            <button className="text-button" onClick={() => selectView('opsStores')}>
              查看连接 <ArrowUpRight size={14} />
            </button>
          </div>
        </IssueFold>
      )}
      <details className="method-info">
        <summary>
          <Database size={14} />
          {scope === 'store'
            ? '整店汇总 · 发货前请核对各集群缺货情况'
            : settings.direction === 'to'
              ? '按收货集群计算 · 未启用断货修正'
              : '按发货集群计算 · 补货口径'}
          <ChevronDown size={14} />
        </summary>
        <p>
          按到货日期抵扣补货计划。Ozon 无日期在途仅展示，避免重复抵扣。
          {scope === 'store'
            ? '整店汇总使用默认补货规则，不做断货修正；合计库存充足仍可能存在局部集群缺货，发货前请切回分集群核对。'
            : settings.direction === 'to'
              ? '当前为收货集群需求，断货修正不启用；可在补货策略切换发货集群。'
              : '断货修正需要足够的历史采样，可在货号详情中查看依据。'}
        </p>
      </details>
      <section className="metrics">
        <MetricGlass>
          <span>
            可售库存 <Box size={17} />
          </span>
          <strong>
            {fmt(total('available'))}
            <small>件</small>
          </strong>
        </MetricGlass>
        <MetricGlass>
          <span>
            待补货记录 <TriangleAlert size={17} />
          </span>
          <strong className={alertRows.length ? 'orange-text' : ''}>
            {rows.length ? fmt(alertRows.length) : '—'}
            <small>条</small>
          </strong>
          <p>
            <i className="mini-dot red-dot" />
            {alertRows.filter((r) => r.status === 'out' || r.status === 'urgent').length} 条需优先处理
          </p>
        </MetricGlass>
        <MetricGlass>
          <span>
            建议补货 <Truck size={17} />
          </span>
          <strong>
            {fmt(total('quantity'))}
            <small>件</small>
          </strong>
          <p>{scope === 'store' ? '按整店货号与默认规则重算' : '按各集群独立规则计算'}</p>
        </MetricGlass>
        <MetricGlass>
          <span>
            近 {settings.days} 天销量 <Activity size={17} />
          </span>
          <strong>
            {fmt(total('recent'))}
            <small>件</small>
          </strong>
          <p>FBO 订单件数，已剔除取消单</p>
        </MetricGlass>
      </section>
      {(tab === 'overview' || tab === 'clusters') && (
        <section className="charts">
          <div className="panel cluster-panel">
            <div className="panel-head">
              <div>
                <h2>{scope === 'store' ? '店铺库存分布' : '集群库存分布'}</h2>
              </div>
              <span className="unit">件 · * 含库存未知记录</span>
            </div>
            {groupStats.length ? (
              <div className="cluster-bars">
                {groupStats.slice(0, tab === 'clusters' ? 30 : 6).map((g) => (
                  <button
                    key={g.key}
                    onClick={() =>
                      scope === 'store'
                        ? (setStore(g.key),
                          setOpsShop(data?.stores.find((s) => s.id === g.key)?.name || ''))
                        : setCluster(g.cluster)
                    }
                    className="cluster-row"
                  >
                    <div>
                      <span title={scope === 'store' ? g.cluster : clusterLabel(g.cluster)}>
                        {scope === 'store' ? g.cluster : clusterLabel(g.cluster)}
                      </span>
                      <b>
                        {fmt(g.available)}
                        {g.unknown ? '*' : ''}
                      </b>
                    </div>
                    <div className="bar-bg">
                      <span
                        style={{
                          width:
                            Math.max(
                              1,
                              (g.available / Math.max(1, ...groupStats.map((x) => x.available))) * 100,
                            ) + '%',
                        }}
                      />
                    </div>
                    <small>
                      {g.alerts ? (
                        <>
                          <i className="mini-dot red-dot" />
                          {g.alerts} 条补货提醒
                        </>
                      ) : g.unknown ? (
                        '含库存未知记录'
                      ) : (
                        '暂无补货提醒'
                      )}
                    </small>
                  </button>
                ))}
              </div>
            ) : (
              <Empty title="等待集群库存" detail="成功连接 Ozon 后，将展示真实的集群分布。" />
            )}
          </div>
          <div className="panel trend-panel">
            <div className="panel-head">
              <div>
                <h2
                  title={
                    (data?.range
                      ? `${dateLabel(data.range.recent.start)} — ${dateLabel(new Date(new Date(data.range.recent.end).getTime() - 1).toISOString())}`
                      : '完整自然日') + ' · 莫斯科时间'
                  }
                >
                  销量趋势
                </h2>
              </div>
              <div className="legend">
                <span>
                  <i />
                  近期
                </span>
                <span>
                  <i />
                  同期
                </span>
              </div>
            </div>
            {hasRecent && filtered.length ? (
              <div className="trend">
                <SalesTrend
                  points={trend}
                  comparisonAvailable={hasComparison}
                  recentPartial={filtered.some((r) => r.recent == null)}
                  comparisonPartial={hasComparison && filtered.some((r) => r.comparison == null)}
                />
                <div className="chart-foot">
                  <span>近期 {fmt(total('recent'))} 件</span>
                  <span>
                    同期 {fmt(total('comparison'))} 件{!hasComparison ? ' · 数据未取得' : ''}
                  </span>
                </div>
              </div>
            ) : (
              <Empty title="等待销量数据" detail={filtered.length ? "请由管理员点击上方「同步库存与销量」，读取近期和同期 FBO 订单。" : "当前筛选范围内没有商品，请调整筛选条件。"} />
            )}
          </div>
        </section>
      )}
      {tab === 'overview' && !constrained && <OperatingAdvice stores={selectedStores} category={category} />}
      <section className="panel stock-panel">
        <div className="panel-head">
          <div>
            <h2>
              {tab === 'alerts' ? '补货任务清单' : '货号库存明细'}{' '}
              <span className="count">{filtered.length}</span>
            </h2>
          </div>
          <LiquidButton className="button small" disabled={!filtered.length} onClick={exportCsv}>
            <ArrowDownToLine size={15} />
            导出 CSV
          </LiquidButton>
        </div>
        <div className="table-controls work-filter-surface">
          {tab === 'alerts' && (
            <FilterSelect
              aria-label="补货安排"
              value={queue}
              onValueChange={(nextValue) => {
                setQueue(nextValue as 'pending' | 'arranged');
                setPage(1);
              }}
            >
              <option value="pending">待补货</option>
              <option value="arranged">已安排补货</option>
            </FilterSelect>
          )}
          <div className="search">
            <Search size={16} />
            <input
              aria-label="搜索货号或商品"
              placeholder="搜索货号或商品名称"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <FilterSelect
            aria-label="筛选库存状态"
            value={status}
            onValueChange={(nextValue) => setStatus(nextValue)}
          >
            <option value="all">全部状态</option>
            {Object.entries(statuses).map(([k,v]) => (
              <option value={k} key={k}>
                {v[0]}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect aria-label="排序" value={sort} onValueChange={(nextValue) => setSort(nextValue)}>
            <option value="risk">优先显示库存风险</option>
            <option value="stock">可售库存从高到低</option>
            <option value="sales">近期销量从高到低</option>
            <option value="quantity">补货数量从高到低</option>
          </FilterSelect>
        </div>
        <div className="ops-toolbar selection-toolbar">
          <label>
            <input
              type="checkbox"
              aria-label="选择当前筛选全部可补货记录"
              checked={sorted.some(canOrder) && sorted.filter(canOrder).every((r) => picked.includes(r.id))}
              onChange={(e) => setPicked(e.target.checked ? sorted.filter(canOrder).map((r) => r.id) : [])}
            />{' '}
            跨页全选可补货项
          </label>
          <span>已选 {sorted.filter((r) => picked.includes(r.id) && canOrder(r)).length} 条</span>
          <LiquidButton
            className="button primary"
            disabled={!sorted.some((r) => picked.includes(r.id) && canOrder(r))}
            onClick={() => setOrderOpen(true)}
          >
            生成补货单
          </LiquidButton>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>选择</th>
                <th>货号</th>
                <th>分类</th>
                <th>店铺</th>
                <th>{scope === 'store' ? '汇总范围' : '集群'}</th>
                <th className="num">可售库存</th>
                <th className="num">近期 / 同期</th>
                <th className="num">近期日销</th>
                <th className="num">可售天数</th>
                <th>库存状态</th>
                <th className="num">建议补货 / 待入库</th>
                <th>详情</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => (
                <tr
                  key={r.id}
                  onClick={(e) =>
                    openDetail(
                      r,
                      e.currentTarget.querySelector<HTMLButtonElement>('[data-stock-detail-trigger]'),
                    )
                  }
                >
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={'选择 ' + r.offer + ' ' + clusterLabel(r.cluster)}
                      checked={picked.includes(r.id) && canOrder(r)}
                      disabled={!canOrder(r)}
                      onChange={(e) =>
                        setPicked(e.target.checked ? [...picked, r.id] : picked.filter((id) => id !== r.id))
                      }
                    />
                  </td>
                  <td>
                    <b>{r.offer}</b>
                  </td>
                  <td>{categories.label(r.storeId, r.offer)}</td>
                  <td>{r.store}</td>
                  <td className="cluster-cell">
                    {clusterLabel(r.cluster)}
                    {scope === 'store' && <small>{r.clusterCount} 个库存集群</small>}
                  </td>
                  <td className="num">
                    <b>{fmt(r.available)}</b>
                  </td>
                  <td className="num">
                    {fmt(r.recent)} <span className="subtle">/ {fmt(r.comparison)}</span>
                  </td>
                  <td className="num">
                    {fmt(r.recentDaily, 2)}
                    <small>件 / 天</small>
                  </td>
                  <td className="num">
                    {r.daily === 0 ? '无动销' : fmt(r.coverage, 1)}
                    {r.coverage !== null ? ' 天' : ''}
                  </td>
                  <td>
                    <StockStatus row={r} />
                  </td>
                  <td className="num">
                    <b className={r.quantity ? 'accent-text' : ''}>{fmt(r.quantity)}</b>
                    <small>
                      待入库 {fmt(r.plannedInbound)} · 目标期内 {fmt(r.datedInbound)}
                      {r.overdue > 0 ? ' · 有逾期' : ''}
                    </small>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="fee-offer"
                      data-stock-detail-trigger=""
                      aria-haspopup="dialog"
                      aria-label={'查看 ' + r.store + ' ' + r.offer + ' ' + clusterLabel(r.cluster) + ' 详情'}
                      onClick={(e) => {
                        e.stopPropagation();
                        openDetail(r, e.currentTarget);
                      }}
                    >
                      查看详情
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length && (
          <Empty
            title={
              rows.length
                ? tab === 'alerts'
                  ? queue === 'pending'
                    ? '暂无待补货记录'
                    : '暂无已安排补货的风险记录'
                  : '没有匹配的记录'
                : '尚未取得库存数据'
            }
            detail={
              rows.length
                ? '试试其他店铺、集群或货号，或重置筛选。'
                : '接口配置已就绪。完成首次同步后，货号与补货提醒会自动显示在这里。'
            }
          />
        )}
        <div className="table-foot">
          <span>
            显示 {filtered.length ? Math.min((page - 1) * pageSize + 1, filtered.length) : 0}–
            {Math.min(page * pageSize, filtered.length)} / {filtered.length} 条
          </span>
          <div>
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              上一页
            </button>
            <span>
              {page} / {pageCount}
            </span>
            <button disabled={page * pageSize >= filtered.length} onClick={() => setPage((p) => p + 1)}>
              下一页
            </button>
          </div>
        </div>
      </section>
      <div className="method-note">
        <Database size={15} />
        <span>
          库存来源：Ozon FBO · 销量
          {scope === 'store'
            ? '按店铺与货号汇总'
            : `按${settings.direction === 'to' ? '收货' : '发货'}集群归属`}{' '}
          · 前台每 30 分钟检查，仅更新到期数据
        </span>
        <button onClick={() => setModal('source')}>查看口径</button>
      </div>
    </>
  );
}
