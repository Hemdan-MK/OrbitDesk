import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { AlertBanner, Button, Card, PageHeader } from '../components/ui';
import { WorkflowRunDetail } from '../components/workflows/WorkflowRunDetail';
import { WorkflowRunList } from '../components/workflows/WorkflowRunList';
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflow Execution History"
        description="Launch durable BullMQ triage workflows, inspect step checkpoints, resume failures, or cancel active runs."
      />

      <Card>
        <form onSubmit={(e) => void handleStart(e)} className="flex flex-wrap items-end gap-3">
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
          <Button type="submit" disabled={busy}>
            {busy ? 'Launching…' : 'Run Jira Triage Workflow'}
          </Button>
        </form>
      </Card>

      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      <div className="grid gap-6 lg:grid-cols-3">
        <WorkflowRunList
          workflows={listQuery.data?.workflows ?? []}
          activeRunId={activeRunId}
          onSelectRun={setSelectedRunId}
        />

        <WorkflowRunDetail
          detail={detailQuery.data}
          onResume={(runId) => {
            if (!session) return;
            void resumeWorkflow(apiBaseUrl, session.token, runId).then(() =>
              queryClient.invalidateQueries({ queryKey: ['workflow-detail'] }),
            );
          }}
          onCancel={(runId) => {
            if (!session) return;
            void cancelWorkflow(apiBaseUrl, session.token, runId).then(() =>
              queryClient.invalidateQueries(),
            );
          }}
        />
      </div>
    </div>
  );
}
