import { Link } from 'react-router-dom';
import type { WorkflowDetail } from '../../lib/api';
import { EvidenceReportCard } from '../EvidenceReportCard';
import { AlertBanner, Badge, Button, Card, statusToBadgeTone } from '../ui';

export function WorkflowRunDetail({
  detail,
  onResume,
  onCancel,
}: {
  detail: WorkflowDetail | undefined;
  onResume: (runId: string) => void;
  onCancel: (runId: string) => void;
}) {
  if (!detail) {
    return (
      <Card as="section" className="lg:col-span-2">
        <p className="text-sm text-slate-500">
          Select or launch a workflow run to inspect details.
        </p>
      </Card>
    );
  }

  return (
    <Card as="section" className="space-y-4 lg:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Run <code className="text-xs">{detail.workflowRun.id}</code>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Status: <strong>{detail.workflowRun.status}</strong>
            {detail.workflowRun.latencyMs !== null ? ` · ${detail.workflowRun.latencyMs} ms` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {detail.workflowRun.status === 'awaiting_approval' && (
            <Link
              to="/approvals"
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Review in Approval Center
            </Link>
          )}
          {detail.workflowRun.status !== 'completed' &&
            detail.workflowRun.status !== 'cancelled' && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onResume(detail.workflowRun.id)}
                >
                  Resume
                </Button>
                <Button variant="danger" size="sm" onClick={() => onCancel(detail.workflowRun.id)}>
                  Cancel
                </Button>
              </>
            )}
        </div>
      </div>

      {detail.workflowRun.errorMessage && (
        <AlertBanner tone="error">{detail.workflowRun.errorMessage}</AlertBanner>
      )}

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Checkpointed Steps
        </h3>
        <ul className="space-y-1.5 text-sm">
          {detail.steps.map((s) => (
            <li
              key={s.stepName}
              className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
            >
              <span>
                {s.stepOrder}. <strong>{s.stepName}</strong>
              </span>
              <div className="flex items-center gap-2">
                <Badge tone={statusToBadgeTone(s.status)}>{s.status}</Badge>
                <span className="text-xs text-slate-500">attempts: {s.attempts}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      {detail.workflowRun.summary && (
        <div className="border-t border-slate-200 pt-4">
          <EvidenceReportCard
            answer={detail.workflowRun.summary.answer}
            verifiedFacts={detail.workflowRun.summary.verifiedFacts}
            inferences={detail.workflowRun.summary.inferences}
            recommendations={detail.workflowRun.summary.recommendations}
            unknowns={detail.workflowRun.summary.unknowns}
            citations={detail.workflowRun.summary.citations}
          />
        </div>
      )}
    </Card>
  );
}
