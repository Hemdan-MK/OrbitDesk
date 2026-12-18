import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-500/12 orbit-text-secondary border-slate-500/25 backdrop-blur-sm',
  success: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/35 backdrop-blur-sm',
  warning: 'bg-amber-500/15 text-amber-600 border-amber-500/35 backdrop-blur-sm',
  danger: 'bg-red-500/15 text-red-600 border-red-500/35 backdrop-blur-sm',
  info: 'orbit-accent-soft border-[var(--border-strong)] backdrop-blur-sm',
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
