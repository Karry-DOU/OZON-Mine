'use client';
import type {DashboardData,InventoryRow} from '../lib/inventory-types';
import { useRef, useState, useEffect, type ReactNode } from 'react';
import { ExternalLink, X, ChevronRight } from 'lucide-react';
import { LiquidButton } from './liquid-controls';
import { clusterLabel } from '../lib/cluster-label';
import { ForecastDetail } from './replenishment';
import { fmt, humanTime, StockStatus } from './inventory-display';

export function useStockDetail(data:DashboardData|null) {
  const [detail, setDetail] = useState<InventoryRow|null>(null);
  const detailTrigger = useRef<HTMLElement | null>(null);
  function openDetail(
    row: InventoryRow,
    trigger: HTMLElement | null = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  ) {
    detailTrigger.current = trigger;
    trigger?.focus({ preventScroll: true });
    setDetail(row);
  }
  function closeDetail() {
    const trigger = detailTrigger.current;
    detailTrigger.current = null;
    setDetail(null);
    // Native dialogs can lose their return target when React unmounts the dialog.
    requestAnimationFrame(() => {
      if (
        trigger?.isConnected &&
        (document.activeElement === document.body || document.activeElement === document.documentElement)
      ) {
        trigger.focus({ preventScroll: true });
      }
    });
  }
  const [previousData,setPreviousData]=useState(data);
  if(previousData!==data){
    setPreviousData(data);
    if(detail)setDetail([...(data?.rows??[]),...(data?.aggregatedRows??[])].find(r=>r.id===detail.id)??null);
  }
  return { detail, setDetail, openDetail, closeDetail };
}

export type StoreDraft = {
  id?: string;
  timezone?: string;
  name?: string;
  client_id?: string;
  api_key?: string;
  enabled?: boolean;
};
type ModalProps = {
  modal: string;
  setModal: (value: string) => void;
  error: string;
  editStore: StoreDraft;
  setEditStore: (draft: StoreDraft) => void;
  storeAction: (action: string, store: StoreDraft) => Promise<void>;
};
export function DashboardDialog({
  modal,
  setModal,
  error,
  editStore,
  setEditStore,
  storeAction,
}: ModalProps) {
  return (
    modal && (
      <div className="modal-backdrop" onClick={() => setModal('')}>
        <section
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-label={modal === 'store' ? '店铺配置' : '数据口径'}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-head">
            <h2>{modal === 'store' ? (editStore.id ? '编辑店铺' : '添加店铺') : '数据来源与计算口径'}</h2>
            <button onClick={() => setModal('')} aria-label="关闭窗口">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {modal === 'store' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                storeAction('save', editStore);
              }}
            >
              <div className="form-grid">
                <label>
                  店铺名称
                  <input
                    required
                    value={editStore.name || ''}
                    onChange={(e) => setEditStore({ ...editStore, name: e.target.value })}
                  />
                </label>
                <label>
                  店铺时区
                  <input
                    required
                    placeholder="Europe/Moscow"
                    value={editStore.timezone ?? 'Europe/Moscow'}
                    onChange={(e) => setEditStore({ ...editStore, timezone: e.target.value })}
                  />
                </label>
                <label>
                  Seller API Client ID
                  <input
                    required
                    placeholder="纯数字，例如 2924681"
                    inputMode="numeric"
                    value={editStore.client_id || ''}
                    onChange={(e) => setEditStore({ ...editStore, client_id: e.target.value })}
                  />
                </label>
                <label className="full">
                  Seller API Key
                  <input
                    type="password"
                    autoComplete="new-password"
                    required={!editStore.id}
                    placeholder={editStore.id ? '留空保留原密钥' : '填写 Seller API 密钥'}
                    value={editStore.api_key || ''}
                    onChange={(e) => setEditStore({ ...editStore, api_key: e.target.value })}
                  />
                </label>
                <p className="muted-text full">使用同店 Seller API 数字 ID 和密钥，勿填广告凭据。</p>
                <label className="checkbox full">
                  <input
                    type="checkbox"
                    checked={editStore.enabled !== false}
                    onChange={(e) => setEditStore({ ...editStore, enabled: e.target.checked })}
                  />
                  启用该店铺的自动监控
                </label>
              </div>
              <div className="modal-actions">
                <LiquidButton type="button" className="button" onClick={() => setModal('')}>
                  取消
                </LiquidButton>
                <LiquidButton className="button primary">保存店铺</LiquidButton>
              </div>
            </form>
          ) : (
            <div className="source-copy">
              <p>
                <b>库存：</b>Ozon <code>/v1/analytics/stocks</code>，按仓库记录汇总到店铺 × 集群 ×
                货号。商品货号使用 <code>offer_id</code>；内部商品编号仅用于接口关联。
              </p>
              <p>
                <b>销量：</b>
                <code>/v3/posting/fbo/list</code>
                ，按订单创建日统计非取消订单的商品件数。包含尚未签收订单，未扣除售后退货；用于估计需求，不代表净销售收入。
              </p>
              <p>
                <b>时间：</b>按莫斯科 UTC+3
                的完整自然日统计，排除今天。同期选择相同天数的历史窗口。同期查询无权限或失败时保留缺失状态，不当作
                0。
              </p>
              <p>
                <b>可售天数：</b>可售库存 ÷
                所选日均销量。分集群的预测独立计算；不分集群则按店铺与货号汇总原始库存和销量，用默认规则重算日销与预警，不启用断货修正。不同店铺不合并。
              </p>
              <p>
                <b>补货抵扣</b>　未忽略的在途和申请中余量全部抵扣建议量。预计到货日仅用于判断何时缺货，已入库和已取消数量不参与抵扣。
              </p>
              <p>
                <b>断货修正：</b>每次成功库存同步积累当日最低观测值，保留 120 天；仅发货集群且至少 7
                个有货采样日、70% 周期覆盖时启用。每日需至少 2 次跨 6 小时采样，估计值不超过原日销 2
                倍。缺失观测不当作零，采样不能保证全天有货。
              </p>
              <p>
                <b>采样依据：</b>
                每条货号详情提供样本覆盖和需求修正说明。同期模式尚未使用未来覆盖期的季节预测。
              </p>
              <p>
                <b>刷新：</b>
                页面打开且处于前台时自动轮询；关闭页面后不会在后台持续调度。未配置向外部消息平台发送提醒。
              </p>
              <p>
                <b>数据状态：</b>
                部分店铺成功时只汇总已取得的数据。过期库存会保留展示并停止可靠的补货建议。库存接口未返回的集群货号不擅自按零库存处理。
              </p>
              <a href="https://docs.ozon.ru/api/seller/" target="_blank" rel="noreferrer">
                Ozon Seller API 官方文档 <ExternalLink size={14} />
              </a>
            </div>
          )}
          {error && <p className="form-error">{error}</p>}
        </section>
      </div>
    )
  );
}

function DetailDialog({onClose,children}:{onClose:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className="modal detail-modal fee-dialog" aria-label="货号补货详情"
    onCancel={event=>{event.preventDefault();onClose();}}
    onClick={event=>{
      if(event.target!==event.currentTarget)return;
      const box=event.currentTarget.getBoundingClientRect();
      if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)onClose();
    }}>{children}</dialog>;
}

export function InventoryDetail({
  detail,
  closeDetail,
  onStop,
  onArrange,
}: {
  detail: InventoryRow;
  closeDetail: () => void;
  onStop: () => void;
  onArrange: () => void;
}) {
  return (
    detail && (
      <DetailDialog key={detail.id} onClose={closeDetail}>
        <div className="modal-head">
          <div>
            <small className="eyebrow">货号明细</small>
            <h2>{detail.offer}</h2>
          </div>
          <button onClick={closeDetail} aria-label="关闭详情">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="detail-context">
          {detail.store} <ChevronRight size={14} /> {clusterLabel(detail.cluster)}
        </div>
        <StockStatus row={detail} />
        <dl>
          {[
            ['可售库存', fmt(detail.available) + ' 件'],
            ['在途 / 抵扣', fmt(detail.transitPending) + ' / ' + fmt(detail.transitDeducted) + ' 件'],
            ['申请中 / 抵扣', fmt(detail.requestedPending) + ' / ' + fmt(detail.requestedDeducted) + ' 件'],
            ['抵扣合计', fmt(detail.plannedInbound) + ' 件'],
            ['近期销量', fmt(detail.recent) + ' 件'],
            ['同期销量', fmt(detail.comparison) + ' 件'],
            ['预测日销', fmt(detail.daily, 2) + ' 件/天'],
            ['到货 / 安全 / 目标', `${detail.rule.lead} / ${detail.rule.safety} / ${detail.rule.target} 天`],
            ['建议补货', fmt(detail.quantity) + ' 件'],
            ['库存更新时间', humanTime(detail.stockAt)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="formula">
          {detail.stale
            ? '库存已过期，暂停可靠的补货建议。'
            : detail.status === 'unknown'
              ? '数据不完整或集群无法匹配，请先核对数据。'
              : `预测日销 ${fmt(detail.daily, 2)} 件，按 ${detail.rule.target} 天逐日计算。建议量已考虑有日期的未入库计划。`}
        </p>
        <LiquidButton className="button stop-detail-button" onClick={onStop}>
          {detail.stop?.stopped ? '恢复货号补货' : '设置此货号停售'}
        </LiquidButton>
        {detail.stop?.stopped && (
          <p className="notice neutral">停售原因：{detail.stop.reason}。该店铺所有集群的补货建议已暂停。</p>
        )}
        <ForecastDetail row={detail} onArrange={onArrange} />
      </DetailDialog>
    )
  );
}
