import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  cancelWorkflow,
  fetchWorkflowDetail,
  fetchWorkflows,
  resumeWorkflow,
  startJiraTriage,
} from '../lib/api';

const ACTIVE_STATUSES = new Set([
  'queued',
  'planning',
  'retrieving_context',
  'analyzing',
  'generating_report',
  'preparing_actions',
  'running',
  'executing',
]);

export function WorkflowsPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [projectKey, setProjectKey] = useState('OPS');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['workflows', session?.activeOrganization.id],
    queryFn: () => fetchWorkflows(apiBaseUrl, session!.token),
    enabled: Boolean(session),
    refetchInterval: (query) => {
      const rows = query.state.data?.workflows ?? [];
      return rows.some((r) => ACTIVE_STATUSES.has(r.status)) ? 1000 : false;
    },
  });

  const activeRunId = selectedRunId ?? listQuery.data?.workflows[0]?.id ?? null;

  useEffect(() => {
    if (!selectedRunId && listQuery.data?.workflows[0]) {
      setSelectedRunId(listQuery.data.workflows[0].id);
    }
  }, [listQuery.data, selectedRunId]);

  const detailQuery = useQuery({
    queryKey: ['workflow-detail', activeRunId],
    queryFn: () => fetchWorkflowDetail(apiBaseUrl, session!.token, activeRunId!),
    enabled: Boolean(session && activeRunId),
    refetchInterval: (query) => {
      const status = query.state.data?.workflowRun.status;
      return status && ACTIVE_STATUSES.has(status) ? 1000 : false;
    },
  });

  async function handleStart(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await startJiraTriage(apiBaseUrl, session.token, projectKey);
      setSelectedRunId(res.workflowRun.id);
      await queryClient.invalidateQueries({ queryKey: ['workflows'] });
      await queryClient.invalidateQueries({ queryKey: ['tool-executions'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed starting workflow');
    } finally {
      setBusy(false);
    }
  }

  const detail = detailQuery.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Workflow Execution History</h1>
        <p className="text-sm text-slate-600">
          Launch durable BullMQ triage workflows, inspect step checkpoints, resume failures, or
          cancel active runs.
        </p>
      </div>

      <form
        onSubmit={(e) => void handleStart(e)}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Target Jira Project Key
          <input
            type="text"
            required
            value={projectKey}
            onChange={(e) => setProjectKey(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {busy ? 'Launching…' : 'Run Jira Triage Workflow'}
        </button>
      </form>

      {error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h2 className="mb-3 text-sm font-semibold uppercase text-slate-500">Runs</h2>
          <ul className="space-y-2">
            {(listQuery.data?.workflows ?? []).map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  onClick={() => setSelectedRunId(w.id)}
                  className={`w-full rounded-lg border p-2.5 text-left text-sm ${
                    activeRunId === w.id
                      ? 'border-indigo-500 bg-indigo-50'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                  }`}
                >
                  <div className="font-semibold text-slate-900">{w.workflowType}</div>
                  <div className="mt-1 flex items-center justify-between text-xs text-slate-600">
                    <span className="rounded-full bg-white px-2 py-0.5 font-medium">
                      {w.status}
                    </span>
                    <span>{w.id.slice(0, 8)}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          {!detail ? (
            <p className="text-sm text-slate-500">
              Select or launch a workflow run to inspect details.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Run <code className="text-xs">{detail.workflowRun.id}</code>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Status: <strong>{detail.workflowRun.status}</strong>
                    {detail.workflowRun.latencyMs !== null
                      ? ` · ${detail.workflowRun.latencyMs} ms`
                      : ''}
                  </p>
                </div>
                <div className="flex gap-2">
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
                        <button
                          type="button"
                          onClick={() =>
                            void resumeWorkflow(
                              apiBaseUrl,
                              session!.token,
                              detail.workflowRun.id,
                            ).then(() =>
                              queryClient.invalidateQueries({ queryKey: ['workflow-detail'] }),
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          Resume
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void cancelWorkflow(
                              apiBaseUrl,
                              session!.token,
                              detail.workflowRun.id,
                            ).then(() => queryClient.invalidateQueries())
                          }
                          className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">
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
                      <span className="text-xs text-slate-600">
                        {s.status} (attempts: {s.attempts})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
