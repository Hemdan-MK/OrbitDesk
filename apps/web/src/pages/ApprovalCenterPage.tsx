import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  statusToBadgeTone,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  confirmToolExecution,
  fetchToolExecutions,
  rejectToolExecution,
  resumeWorkflow,
} from '../lib/api';

export function ApprovalCenterPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const execQuery = useQuery({
    queryKey: ['tool-executions', session?.activeOrganization.id],
    queryFn: () => fetchToolExecutions(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  async function handleDecision(
    executionId: string,
    workflowRunId: string | null,
    approve: boolean,
  ) {
    if (!session) return;
    setBusyId(executionId);
    setError(null);
    try {
      if (approve) {
        await confirmToolExecution(apiBaseUrl, session.token, executionId);
      } else {
        await rejectToolExecution(apiBaseUrl, session.token, executionId);
      }
      if (workflowRunId) {
        await resumeWorkflow(apiBaseUrl, session.token, workflowRunId);
      }
      await queryClient.invalidateQueries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval action failed');
    } finally {
      setBusyId(null);
    }
  }

  const executions = execQuery.data?.executions ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approval Center"
        description="Review proposed external write actions, inspect exact payloads, and approve or reject before any third-party mutation executes."
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      {executions.length === 0 ? (
        <EmptyState message="No tool executions recorded yet." />
      ) : (
        <div className="space-y-3">
          {executions.map((exec) => (
            <Card key={exec.id} as="article" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base font-semibold text-slate-900">{exec.toolName}</span>
                  <Badge tone={statusToBadgeTone(exec.status)}>{exec.status}</Badge>
                </div>
                <span className="text-xs text-slate-500">Expires: {exec.expiresAt}</span>
              </div>

              <pre className="overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                {JSON.stringify(exec.input, null, 2)}
              </pre>

              {exec.output !== null && exec.output !== undefined && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
                  <strong>Execution Output:</strong> {JSON.stringify(exec.output)}
                </div>
              )}

              {exec.status === 'pending_approval' && (
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    disabled={busyId === exec.id}
                    onClick={() => void handleDecision(exec.id, exec.workflowRunId, true)}
                  >
                    Approve &amp; Execute
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyId === exec.id}
                    onClick={() => void handleDecision(exec.id, exec.workflowRunId, false)}
                  >
                    Reject
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
