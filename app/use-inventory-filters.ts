'use client';
import { useEffect, useMemo, useState } from 'react';
import type { ViewScope } from '../lib/scope';
import { dayMs, defaults, type Settings } from '../lib/model';
import type { useSkuCategories } from './sku-category-context';
import { reminderQueue } from '../lib/operations';
import { isAlert } from './inventory-display';

const dateLabel = (s: string) => new Date(new Date(s).getTime() + 10800000).toISOString().slice(0, 10);
export function useInventoryFilters(
  tab: string,
  data: any,
  viewData: any,
  categories: ReturnType<typeof useSkuCategories>,
) {
  const [store, setStore] = useState('all');
  const [cluster, setCluster] = useState('all');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('risk');
  const [category, setCategory] = useState('');
  const [queue, setQueue] = useState<'pending' | 'arranged'>('pending');
  const [scope, setScope] = useState<ViewScope>('cluster');
  useEffect(() => {
    try {
      if (localStorage.getItem('stockroom:view-scope') === 'store') setScope('store');
    } catch {}
  }, []);
  const [picked, setPicked] = useState<string[]>([]),
    [orderOpen, setOrderOpen] = useState(false),
    [stopProduct, setStopProduct] = useState<any>(null);
  useEffect(() => {
    setPicked([]);
  }, [store, cluster, query, status, tab, queue, category]);
  useEffect(() => {
    setPage(1);
  }, [store, cluster, query, status, tab, category, queue]);
  function changeScope(value: ViewScope) {
    setScope(value);
    setCluster('all');
    setPicked([]);
    setPage(1);
    setOrderOpen(false);
    try {
      localStorage.setItem('stockroom:view-scope', value);
    } catch {}
  }
  const rawRows: any[] = viewData?.rows || [],
    rows: any[] = (scope === 'store' ? viewData?.aggregatedRows : rawRows) || [],
    settings: Settings = data?.settings || defaults;
  const clusters = [
    ...new Set<string>(rows.filter((r) => store === 'all' || r.storeId === store).map((r) => r.cluster)),
  ].sort();
  const matching = useMemo(
    () =>
      rows.filter(
        (r) =>
          (store === 'all' || r.storeId === store) &&
          (scope === 'store' || cluster === 'all' || r.cluster === cluster) &&
          categories.matches(category, r.storeId, r.offer) &&
          (!query || [r.offer, r.name].some((s) => String(s).toLowerCase().includes(query.toLowerCase()))) &&
          (status === 'all' || r.status === status),
      ),
    [rows, store, cluster, query, status, scope, category, categories],
  );
  const filtered = tab === 'alerts' ? matching.filter((r) => reminderQueue(r) === queue) : matching;
  const sorted = [...filtered].sort((a, b) =>
    sort === 'stock'
      ? (b.available ?? -1) - (a.available ?? -1)
      : sort === 'sales'
        ? (b.recent ?? -1) - (a.recent ?? -1)
        : sort === 'quantity'
          ? (b.quantity ?? -1) - (a.quantity ?? -1)
          : ['out', 'urgent', 'low', 'unknown', 'healthy', 'quiet', 'paused'].indexOf(a.status) -
            ['out', 'urgent', 'low', 'unknown', 'healthy', 'quiet', 'paused'].indexOf(b.status),
  );
  const selectedStores = (data?.stores || []).filter(
    (s: any) => s.enabled && (store === 'all' || s.id === store),
  );
  const total = (key: string) => {
    const vals = filtered.filter((r) => r[key] !== null && r[key] !== undefined);
    return vals.length ? vals.reduce((n, r) => n + r[key], 0) : null;
  };
  const alertRows = matching.filter(isAlert),
    activeCount = selectedStores.filter((s: any) => s.at && !s.stale && !s.health.inventoryError).length;
  const groupStats = [...new Set<string>(filtered.map((r) => (scope === 'store' ? r.storeId : r.cluster)))]
    .map((c) => {
      const rr = filtered.filter((r) => (scope === 'store' ? r.storeId : r.cluster) === c);
      return {
        key: c,
        cluster: scope === 'store' ? rr[0].store : c,
        rows: rr.length,
        alerts: rr.filter(isAlert).length,
        available: rr.reduce((n, r) => n + (r.available || 0), 0),
        unknown: rr.filter((r) => r.available === null).length,
      };
    })
    .sort((a, b) => b.alerts - a.alerts || b.available - a.available);
  const daily = (viewData?.daily || []).filter(
    (r: any) =>
      (store === 'all' || r.storeId === store) &&
      (scope === 'store' || cluster === 'all' || r.cluster === cluster) &&
      filtered.some(
        (f) =>
          f.storeId === r.storeId && (scope === 'store' || f.cluster === r.cluster) && f.offer === r.offer,
      ),
  );
  const trend = Array.from({ length: settings.days }, (_, i) => {
    const rd = data?.range
      ? dateLabel(new Date(new Date(data.range.recent.start).getTime() + i * dayMs).toISOString())
      : '';
    const cd = data?.range
      ? dateLabel(new Date(new Date(data.range.comparison.start).getTime() + i * dayMs).toISOString())
      : '';
    return {
      recentDate: rd,
      comparisonDate: cd,
      recent: daily
        .filter((r: any) => r.period === 'recent' && r.date === rd)
        .reduce((n: number, r: any) => n + r.quantity, 0),
      comparison: daily
        .filter((r: any) => r.period === 'comparison' && r.date === cd)
        .reduce((n: number, r: any) => n + r.quantity, 0),
    };
  });
  const hasRecent = filtered.some((r) => r.recent != null),
    hasComparison = filtered.some((r) => r.comparison != null);

  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pageCount);
  const pageRows = sorted.slice((current - 1) * pageSize, current * pageSize);
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);
  return {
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
    changeScope,
    picked,
    setPicked,
    orderOpen,
    setOrderOpen,
    stopProduct,
    setStopProduct,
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
    page: current,
    setPage,
    pageSize,
    pageCount,
    pageRows,
  };
}
