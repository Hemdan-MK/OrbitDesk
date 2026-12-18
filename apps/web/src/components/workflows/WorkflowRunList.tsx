import type { WorkflowSummary } from '../../lib/api';
import { Badge, Card, statusToBadgeTone } from '../ui';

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
    <Card as="section" className="p-4">
      <h2 className="mb-3 text-[11px] font-bold uppercase tracking-wider orbit-text-muted">Runs</h2>
      {workflows.length === 0 ? (
        <p className="text-xs orbit-text-muted">No runs recorded yet.</p>
      ) : (
        <ul className="space-y-2">
          {workflows.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                onClick={() => onSelectRun(w.id)}
                className={`w-full rounded-xl border p-3 text-left text-sm transition ${
                  activeRunId === w.id
                    ? 'border-cyan-400/55 bg-indigo-500/15'
                    : 'orbit-subsurface hover:border-indigo-400/40'
                }`}
              >
                <div className="font-semibold orbit-text-primary">{w.workflowType}</div>
                <div className="mt-1.5 flex items-center justify-between text-xs orbit-text-secondary">
                  <Badge tone={statusToBadgeTone(w.status)}>{w.status}</Badge>
                  <span className="font-mono">{w.id.slice(0, 8)}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
