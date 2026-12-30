'use client';

import {useEffect, useId, useRef, useState, type ComponentProps, type ReactNode} from 'react';
import {Check, RefreshCw} from 'lucide-react';

type Props = ComponentProps<'button'> & {
  running: boolean;
  success: boolean;
  busyLabel?: ReactNode;
  progress?: number;
};

// Only estimate the fill when the server has not reported a value.
function unknownEaseIn(elapsedMs: number): number {
  const rampMs = 14000;
  if (elapsedMs <= rampMs) {
    const t = elapsedMs / rampMs;
    return 0.85 * t * t;
  }
  const extra = (elapsedMs - rampMs) / 28000;
  return 0.85 + 0.09 * (1 - Math.exp(-extra));
}

export function SyncButton({
  running,
  success,
  busyLabel,
  progress,
  children,
  className = '',
  disabled,
  ...rest
}: Props) {
  const progressId = useId();
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [display, setDisplay] = useState(0);
  const [wasRunning, setWasRunning] = useState(false);
  if (running !== wasRunning) {
    setWasRunning(running);
    setPhase(running ? 'running' : success ? 'done' : 'idle');
    setDisplay(!running && success ? 1 : 0);
  }
  const startRef = useRef(0);
  const currentRef = useRef(0);
  const targetRef = useRef(0);
  const known = progress != null && Number.isFinite(progress);

  useEffect(() => {
    if (known) {
      targetRef.current = Math.max(0, Math.min(0.99, progress));
    }
  }, [known, progress]);

  useEffect(() => {
    if (running) {
      if (startRef.current === 0) {
        startRef.current = performance.now();
        currentRef.current = 0;
      }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let raf = 0;
      let interval: ReturnType<typeof setInterval> | undefined;

      const step = (now: number) => {
        const elapsed = Math.max(0, now - startRef.current);
        const goal = known ? targetRef.current : unknownEaseIn(elapsed);
        const cur = currentRef.current;
        // An estimate must never outrun a newly reported value.
        const nextGoal = known ? goal : Math.max(cur, goal);
        const delta = nextGoal - cur;
        const next = reduced || delta < 0.001 ? nextGoal : cur + delta * (known ? 0.14 : 0.18);
        currentRef.current = Math.min(0.99, next);
        setDisplay(currentRef.current);
        if (!reduced) raf = requestAnimationFrame(step);
      };

      if (reduced) {
        step(performance.now());
        interval = setInterval(() => step(performance.now()), 320);
      } else {
        raf = requestAnimationFrame(step);
      }
      return () => {
        if (raf) cancelAnimationFrame(raf);
        if (interval) clearInterval(interval);
      };
    }

    // Stopped running
    if (startRef.current === 0) return;
    startRef.current = 0;
    currentRef.current = success ? 1 : 0;
  }, [running, success, known]);

  useEffect(() => {
    if (phase !== "done" || running) return;
    const timer = setTimeout(() => {
      currentRef.current = 0;
      setDisplay(0);
      setPhase('idle');
    }, 760);
    return () => clearTimeout(timer);
  }, [phase, running]);

  const pct = phase === 'done' ? 100 : phase === 'idle' ? 0 : Math.min(99, Math.max(0, Math.round(display * 100)));
  const active = phase === 'running' || phase === 'done';
  const numeric = phase === 'done' || (phase === 'running' && known);

  return (
    <button
      {...rest}
      className={className ? `${className} sync-button` : 'sync-button'}
      disabled={disabled || running}
      aria-busy={running}
      aria-describedby={[rest["aria-describedby"], numeric && progressId].filter(Boolean).join(" ") || undefined}
      data-sync={phase}
    >
      <span className="sync-fill" aria-hidden="true" style={{transform: `scaleX(${phase === 'done' ? 1 : display})`}} />
      <span className="sync-track" aria-hidden="true" style={{transform: `scaleX(${phase === 'done' ? 1 : display})`}} />
      <span className="sync-caption" aria-hidden={active}>{children}</span>
      {active && (
        <span className="sync-label" data-numeric={numeric}>
          {phase === 'done' ? (
            <Check size={15} strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <span className="sync-rotor" aria-hidden="true">
              <RefreshCw size={15} strokeWidth={2.1} />
            </span>
          )}
          <span className="sync-text">{phase === 'done' ? '已同步' : (busyLabel ?? '同步中')}</span>
          {numeric && <span className="sync-pct" aria-hidden="true">{pct}%</span>}
        </span>
      )}
      {numeric && <span hidden id={progressId}>同步进度 {pct}%</span>}
    </button>
  );
}
