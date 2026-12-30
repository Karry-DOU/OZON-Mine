'use client';
import {RefreshCw} from 'lucide-react';
import {useState, useEffect, useRef} from 'react';
import {SyncButton} from './sync-button';

export function LedgerSync({reload}: {reload: () => void}) {
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const initialRead = useRef(true);
  const reloadRef = useRef(reload);
  useEffect(() => { reloadRef.current = reload; }, [reload]);

  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let checking=false;
    async function check() {
      if(checking || controller.signal.aborted)return;
      checking=true;
      try {
        const r = await fetch('/api/ledger-sync', {cache: 'no-store', signal: controller.signal});
        if (!r.ok) throw Error();
        const status = await r.json() as {pending: string | null};
        if (controller.signal.aborted) return;
        if (pending && !status.pending) {
          setDone(true);
          reloadRef.current();
        }
        setPending(status.pending);
        setError(current=>current==='同步状态暂不可用'?'':current);
      } catch {
        if (!controller.signal.aborted) setError('同步状态暂不可用');
      } finally { checking=false; }
    }
    // Only mount triggers an immediate read. Completion and its UI reset never do.
    if (initialRead.current) {
      queueMicrotask(() => {
        if (controller.signal.aborted) return;
        initialRead.current = false;
        void check();
      });
    }
    const timer = setInterval(() => {
      if (!document.hidden) void check();
    }, pending ? 10000 : 120000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [pending, busy]);

  useEffect(() => {
    if (!done || busy || pending) return;
    const timer = setTimeout(() => setDone(false), 1000);
    return () => clearTimeout(timer);
  }, [done, busy, pending]);

  async function sync() {
    if (busy || pending) return;
    initialRead.current = false;
    setBusy(true);
    setDone(false);
    setError('');
    try {
      const r = await fetch('/api/ledger-sync', {method: 'POST', headers: {'X-Sync-Action': 'refresh'}});
      if (!r.ok) throw Error();
      const status = await r.json() as {pending: string | null};
      setPending(status.pending);
      if (!status.pending) {
        setDone(true);
        reload();
      }
    } catch {
      setError('提交失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <SyncButton
      className="rail-settings"
      aria-label="同步账本"
      running={!!pending || busy}
      success={done && !error}
      busyLabel={pending ? '同步中' : '提交中'}
      onClick={sync}
      title={pending ? '已排队，等待本机服务同步。电脑离线时仍可查看上次账本。' : '从本机数据库同步到云端，不请求 Ozon'}
    >
      <RefreshCw size={16} />
      <span className="nav-title">同步账本</span>
    </SyncButton>
    {error && <small role="status">{error}</small>}
  </>;
}
