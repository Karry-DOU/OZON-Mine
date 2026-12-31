import type {InventoryRow} from '../lib/inventory-types';
import { reminderQueue } from '../lib/operations';
export const fmt = (n: unknown, d = 0) =>
  n === null || n === undefined ? '—' : Number(n).toLocaleString('zh-CN', { maximumFractionDigits: d });
export const statuses: Record<string,[string,string]> = {
  out: ['缺货', 'red'],
  urgent: ['即将断货', 'red'],
  low: ['需要补货', 'amber'],
  healthy: ['库存充足', 'blue'],
  quiet: ['暂无动销', 'gray'],
  unknown: ['待核实', 'gray'],
  paused: ['已停售', 'gray'],
};
export const isAlert = (r: InventoryRow) => reminderQueue(r) === 'pending';
export const humanTime = (s?: string|null) =>
  s
    ? new Date(s).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '尚未同步';
export function Badge({ status }: { status: string }) {
  const [name, color] = statuses[status] || statuses.unknown;
  return (
    <span className={'badge ' + color}>
      <i />
      {name}
    </span>
  );
}
export function StockStatus({ row }: { row: InventoryRow }) {
  const pending = row.transitPending + row.requestedPending;
  return (
    <>
      <Badge status={row.status} />
      {pending > 0 && (
        <small className="arranged-note">待入库 {fmt(pending)} 件{pending > row.plannedInbound && ' · 已忽略 ' + fmt(pending - row.plannedInbound) + ' 件'}</small>
      )}
    </>
  );
}
