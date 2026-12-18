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
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Runs</h2>
      {workflows.length === 0 ? (
        <p className="text-xs text-slate-500">No runs recorded yet.</p>
      ) : (
        <ul className="space-y-2">
          {workflows.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                onClick={() => onSelectRun(w.id)}
                className={`w-full rounded-lg border p-2.5 text-left text-sm transition ${
                  activeRunId === w.id
                    ? 'border-indigo-500 bg-indigo-50'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <div className="font-semibold text-slate-900">{w.workflowType}</div>
                <div className="mt-1 flex items-center justify-between text-xs text-slate-600">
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
