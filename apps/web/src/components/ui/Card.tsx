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
    <Tag className={`rounded-xl border border-slate-200 bg-white p-5 shadow-xs ${className}`}>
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
  return <h2 className={`text-base font-semibold text-slate-900 ${className}`}>{children}</h2>;
}

export function StatCard({
  label,
  value,
  subtext,
  accentClass = 'text-slate-900',
  icon,
}: {
  label: string;
  value: ReactNode;
  subtext?: ReactNode;
  accentClass?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <p className={`mt-1.5 text-2xl font-bold ${accentClass}`}>{value}</p>
      {subtext && <p className="mt-1 text-xs text-slate-500">{subtext}</p>}
    </div>
  );
}
