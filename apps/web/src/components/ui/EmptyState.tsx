import type { ReactNode } from 'react';

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="orbit-surface rounded-2xl border-dashed p-8 text-center">
      <p className="text-sm orbit-text-secondary">{message}</p>
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}
