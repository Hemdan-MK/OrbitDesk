import type { ReactNode } from 'react';

export type AlertTone = 'error' | 'success' | 'info' | 'warning';

const ALERT_CLASSES: Record<AlertTone, string> = {
  error: 'border-red-500/45 bg-red-500/10 text-red-500',
  success: 'border-emerald-500/45 bg-emerald-500/10 text-emerald-500',
  info: 'border-indigo-500/45 bg-indigo-500/10 text-indigo-400',
  warning: 'border-amber-500/45 bg-amber-500/10 text-amber-500',
};

export function AlertBanner({
  tone = 'info',
  children,
  className = '',
}: {
  tone?: AlertTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border p-3.5 text-sm font-medium ${ALERT_CLASSES[tone]} ${className}`}
    >
      {children}
    </div>
  );
}
