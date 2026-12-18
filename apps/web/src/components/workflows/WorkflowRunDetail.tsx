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
      <Card as="section" className="lg:col-span-2 lg:h-[580px]">
        <p className="text-sm orbit-text-muted">
          Select or launch a workflow run to inspect details.
        </p>
      </Card>
    );
  }

  return (
    <Card as="section" className="flex flex-col overflow-hidden !p-0 lg:col-span-2 lg:h-[580px]">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-4">
        <div>
          <h2 className="text-base font-semibold orbit-text-primary">
            Run <code className="orbit-accent font-mono text-xs">{detail.workflowRun.id}</code>
          </h2>
          <p className="mt-0.5 text-xs orbit-text-secondary">
            Status: <strong className="orbit-text-primary">{detail.workflowRun.status}</strong>
            {detail.workflowRun.latencyMs !== null ? ` · ${detail.workflowRun.latencyMs} ms` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {detail.workflowRun.status === 'awaiting_approval' && (
            <Link
              to="/approvals"
              className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-500"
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

      <div className="orbit-scroll max-h-[500px] flex-1 space-y-4 overflow-y-auto px-5 py-4 lg:max-h-none">
        {detail.workflowRun.errorMessage && (
          <AlertBanner tone="error">{detail.workflowRun.errorMessage}</AlertBanner>
        )}

        <div>
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider orbit-text-muted">
            Checkpointed Steps
          </h3>
          <ul className="space-y-1.5 text-sm">
            {detail.steps.map((s) => (
              <li
                key={s.stepName}
                className="orbit-subsurface flex items-center justify-between rounded-xl px-3.5 py-2"
              >
                <span className="orbit-text-primary">
                  <span className="orbit-accent font-mono text-xs">{s.stepOrder}.</span>{' '}
                  <strong>{s.stepName}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <Badge tone={statusToBadgeTone(s.status)}>{s.status}</Badge>
                  <span className="font-mono text-xs orbit-text-muted">attempts: {s.attempts}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {detail.workflowRun.summary && (
          <div className="border-t border-[var(--border-subtle)] pt-4">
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
      </div>
    </Card>
  );
}
