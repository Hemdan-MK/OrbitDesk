import type { WorkflowSummary } from '../../lib/api';
import { Badge, Card, statusToBadgeTone } from '../ui';

function formatShortTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WorkflowRunList({
  workflows,
  activeRunId,
  onSelectRun,
}: {
  workflows: WorkflowSummary[];
  activeRunId: string | null;
  onSelectRun: (runId: string) => void;
}) {
  return (
    <Card as="section" className="flex flex-col p-4 lg:h-[580px]">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
        <h2 className="text-[11px] font-bold uppercase tracking-wider orbit-text-muted">
          Runs ({workflows.length})
        </h2>
        <span className="text-[11px] orbit-text-muted">Scroll to browse</span>
      </div>
      {workflows.length === 0 ? (
        <p className="text-xs orbit-text-muted">No runs recorded yet.</p>
      ) : (
        <ul className="orbit-scroll max-h-[480px] flex-1 space-y-2 overflow-y-auto pr-1.5 lg:max-h-none">
          {workflows.map((w) => {
            const selected = activeRunId === w.id;
            return (
              <li key={w.id}>
                <button
                  type="button"
                  onClick={() => onSelectRun(w.id)}
                  className={`w-full rounded-2xl border p-3 text-left text-sm transition ${
                    selected
                      ? 'orbit-accent-soft border-[var(--border-strong)] shadow-xs'
                      : 'orbit-subsurface border-transparent hover:border-[var(--accent-primary)]'
                  }`}
                >
                  <div className="font-semibold orbit-text-primary">{w.workflowType}</div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs orbit-text-secondary">
                    <Badge tone={statusToBadgeTone(w.status)}>{w.status}</Badge>
                    <span className="font-mono text-[11px] orbit-text-muted">
                      {w.id.slice(0, 8)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] orbit-text-muted">
                    {formatShortTime(w.createdAt)}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
