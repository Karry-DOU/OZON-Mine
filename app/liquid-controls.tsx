'use client';

import {type ComponentProps, type ReactNode} from 'react';
import type {ViewScope} from '../lib/scope';

export function LiquidButton({children, className, ...props}: ComponentProps<'button'>) {
  return <button {...props} className={className}>{children}</button>;
}

export function MetricGlass({children}: {children: ReactNode}) {
  return <div className="metric-slot"><div className="metric-face">{children}</div></div>;
}

export function ScopeLens({scope, onChange}: {scope: ViewScope; onChange: (value: ViewScope) => void}) {
  const options = [['cluster', '分集群'], ['store', '不分集群']] as const;
  const activeIndex = scope === 'store' ? 1 : 0;
  return (
    <div className="scope-switch moving-lens" role="radiogroup" aria-label="统计口径" data-active={activeIndex}>
      <span className="scope-thumb" aria-hidden="true" />
      {options.map(([value, label], index) => (
        <button
          key={value}
          role="radio"
          type="button"
          tabIndex={value === scope ? 0 : -1}
          aria-checked={value === scope}
          onClick={() => onChange(value)}
          onKeyDown={e => {
            if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault();
            const next = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : 1 - index;
            e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
            onChange(options[next][0]);
          }}
        >
          <span className="scope-title">{label}</span>
        </button>
      ))}
    </div>
  );
}
