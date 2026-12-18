import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-red-50 text-red-800 border-red-200',
  info: 'bg-indigo-50 text-indigo-700 border-indigo-200',
};

export function statusToBadgeTone(status: string): BadgeTone {
  switch (status) {
    case 'completed':
    case 'succeeded':
    case 'active':
    case 'connected':
    case 'ready':
    case 'accepted':
      return 'success';
    case 'awaiting_approval':
    case 'pending_approval':
    case 'pending':
    case 'running':
    case 'queued':
      return 'warning';
    case 'failed':
    case 'error':
    case 'not_ready':
    case 'rejected':
    case 'revoked':
    case 'expired':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
