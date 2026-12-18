import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-500/10 orbit-text-secondary border-slate-500/25',
  success: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
  warning: 'bg-amber-500/15 text-amber-500 border-amber-500/35',
  danger: 'bg-red-500/15 text-red-500 border-red-500/30',
  info: 'orbit-accent-soft border-sky-500/30',
};

export function statusToBadgeTone(status: string): BadgeTone {
  switch (status) {
    case 'completed':
    case 'succeeded':
    case 'active':
    case 'connected':
    case 'ready':
    case 'accepted':
    case 'saved':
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
