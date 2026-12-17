import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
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
      <div>
        <h1 className="text-xl font-bold text-slate-900">Approval Center</h1>
        <p className="text-sm text-slate-600">
          Review proposed external write actions, inspect exact payloads, and approve or reject
          before any third-party mutation executes.
        </p>
      </div>

      {error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </div>
      )}

      {executions.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
          No tool executions recorded yet.
        </p>
      ) : (
        <ul className="space-y-3">
          {executions.map((exec) => (
            <li
              key={exec.id}
              className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-base font-semibold text-slate-900">{exec.toolName}</span>{' '}
                  <span
                    className={`ml-2 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      exec.status === 'succeeded'
                        ? 'bg-emerald-100 text-emerald-800'
                        : exec.status === 'pending_approval'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {exec.status}
                  </span>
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
                  <button
                    type="button"
                    disabled={busyId === exec.id}
                    onClick={() => void handleDecision(exec.id, exec.workflowRunId, true)}
                    className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    Approve &amp; Execute
                  </button>
                  <button
                    type="button"
                    disabled={busyId === exec.id}
                    onClick={() => void handleDecision(exec.id, exec.workflowRunId, false)}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Reject
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
