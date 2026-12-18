import type { ReactNode } from 'react';

export function Card({
  children,
  className = '',
  as = 'div',
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'section' | 'article' | 'aside';
}) {
  const Tag = as;
  return (
    <Tag className={`orbit-surface rounded-[22px] p-5 transition-colors ${className}`}>
      {children}
    </Tag>
  );
}

export function CardTitle({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <h2 className={`text-base font-semibold tracking-tight orbit-text-primary ${className}`}>
      {children}
    </h2>
  );
}

export function StatCard({
  label,
  value,
  subtext,
  accentClass = 'orbit-text-primary',
  icon,
}: {
  label: string;
  value: ReactNode;
  subtext?: ReactNode;
  accentClass?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="orbit-surface orbit-card-hover rounded-[22px] p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
          {label}
        </p>
        {icon && (
          <span className="orbit-accent-soft flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)]">
            {icon}
          </span>
        )}
      </div>
      <p className={`mt-2.5 text-2xl font-bold tracking-tight ${accentClass}`}>{value}</p>
      {subtext && <div className="mt-1.5 text-xs orbit-text-secondary">{subtext}</div>}
    </div>
  );
}

export function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-500/15">
      <div
        className="orbit-accent-bg h-full rounded-full transition-all duration-300"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
