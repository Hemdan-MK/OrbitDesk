import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { EvidenceReportCard } from '../components/EvidenceReportCard';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  statusToBadgeTone,
} from '../components/ui';
import { WorkflowRunDetail } from '../components/workflows/WorkflowRunDetail';
import { WorkflowRunList } from '../components/workflows/WorkflowRunList';
import { useAuth } from '../context/AuthContext';
import {
  cancelWorkflow,
  deleteSavedReport,
  fetchDashboardOverview,
  fetchReports,
  fetchWorkflowDetail,
  fetchWorkflows,
  resumeWorkflow,
  startJiraTriage,
  type UnifiedReportItem,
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

export function WorkflowsPage({ initialTab = 'runs' }: { initialTab?: 'runs' | 'reports' }) {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'runs' | 'reports'>(initialTab);
  const [reportFilter, setReportFilter] = useState<'all' | 'workflow' | 'assistant'>('all');
  const [projectKey, setProjectKey] = useState('KAN');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const listQuery = useQuery({
    queryKey: ['workflows', session?.activeOrganization.id],
    queryFn: () => fetchWorkflows(apiBaseUrl, session!.token),
    enabled: Boolean(session),
    refetchInterval: (query) => {
      const rows = query.state.data?.workflows ?? [];
      return rows.some((r) => ACTIVE_STATUSES.has(r.status)) ? 1000 : false;
    },
  });

  const activeRunId = selectedRunId ?? listQuery.data?.workflows?.[0]?.id ?? null;

  useEffect(() => {
    if (!selectedRunId && listQuery.data?.workflows?.[0]) {
      setSelectedRunId(listQuery.data.workflows[0].id);
    }
  }, [listQuery.data, selectedRunId]);

  const detailQuery = useQuery({
    queryKey: ['workflow-detail', activeRunId],
    queryFn: () => fetchWorkflowDetail(apiBaseUrl, session!.token, activeRunId!),
    enabled: Boolean(session && activeRunId && tab === 'runs'),
    refetchInterval: (query) => {
      const status = query.state.data?.workflowRun.status;
      return status && ACTIVE_STATUSES.has(status) ? 1000 : false;
    },
  });

  const reportsQuery = useQuery({
    queryKey: ['reports', session?.activeOrganization.id],
    queryFn: () => fetchReports(apiBaseUrl, session!.token),
    enabled: Boolean(session && tab === 'reports'),
  });

  const overviewFallbackQuery = useQuery({
    queryKey: ['dashboard-overview', session?.activeOrganization.id],
    queryFn: () => fetchDashboardOverview(apiBaseUrl, session!.token),
    enabled: Boolean(session && tab === 'reports'),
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
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed starting workflow');
    } finally {
      setBusy(false);
    }
  }

  const apiReports = Array.isArray(reportsQuery.data?.reports) ? reportsQuery.data.reports : [];
  const fallbackReports: UnifiedReportItem[] = (
    Array.isArray(overviewFallbackQuery.data?.recentWorkflows)
      ? overviewFallbackQuery.data.recentWorkflows
      : []
  )
    .filter((w) => w.summary !== null)
    .map((w) => ({
      id: w.id,
      sourceType: 'workflow',
      sourceId: w.id,
      title: w.workflowType,
      status: w.status,
      model: null,
      latencyMs: w.latencyMs,
      summary: w.summary,
      deletable: false,
      createdAt: w.createdAt,
    }));

  const unifiedReports = (apiReports.length > 0 ? apiReports : fallbackReports).filter(
    (r) => reportFilter === 'all' || r.sourceType === reportFilter,
  );

  return (
    <div className="space-y-6">
      <div
        className="orbit-subsurface inline-flex rounded-xl p-1"
        role="tablist"
        aria-label="Workflows and Reports"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'runs'}
          onClick={() => setTab('runs')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
            tab === 'runs'
              ? 'orbit-accent-bg shadow-xs'
              : 'orbit-text-secondary hover:text-[var(--text-primary)]'
          }`}
        >
          Execution &amp; Runs
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'reports'}
          onClick={() => setTab('reports')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
            tab === 'reports'
              ? 'orbit-accent-bg shadow-xs'
              : 'orbit-text-secondary hover:text-[var(--text-primary)]'
          }`}
        >
          Evidence Reports
        </button>
      </div>

      {tab === 'runs' ? (
        <>
          <PageHeader
            title="Workflow Execution History"
            description="Launch durable BullMQ triage workflows, inspect step checkpoints, resume failures, or cancel active runs."
          />

          <Card>
            <form onSubmit={(e) => void handleStart(e)} className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
                Target Jira Project Key
                <input
                  type="text"
                  required
                  value={projectKey}
                  onChange={(e) => setProjectKey(e.target.value)}
                  className="rounded-xl px-3 py-2 text-sm"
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
        </>
      ) : (
        <>
          <PageHeader
            title="Evidence-Backed Reports"
            description="Unified archive of workflow findings and saved AI Assistant investigations."
            actions={
              <div className="orbit-subsurface inline-flex rounded-xl p-0.5">
                {(['all', 'workflow', 'assistant'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setReportFilter(kind)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize transition ${
                      reportFilter === kind
                        ? 'orbit-accent-bg shadow-xs'
                        : 'orbit-text-secondary hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {kind}
                  </button>
                ))}
              </div>
            }
          />

          {unifiedReports.length === 0 ? (
            <EmptyState message="No generated or saved evidence reports yet." />
          ) : (
            <div className="space-y-4">
              {unifiedReports.map((rep) => (
                <Card key={`${rep.sourceType}-${rep.id}`} as="article" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold orbit-text-primary">{rep.title}</h2>
                      <Badge tone="info">{rep.sourceType}</Badge>
                      <Badge tone={statusToBadgeTone(rep.status)}>{rep.status}</Badge>
                      {rep.model && (
                        <span className="font-mono text-xs orbit-text-muted">{rep.model}</span>
                      )}
                    </div>
                    {rep.deletable && session && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete report ${rep.title}`}
                        onClick={() =>
                          void deleteSavedReport(apiBaseUrl, session.token, rep.id).then(() =>
                            queryClient.invalidateQueries({ queryKey: ['reports'] }),
                          )
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>

                  {rep.summary && (
                    <EvidenceReportCard
                      answer={rep.summary.answer}
                      verifiedFacts={rep.summary.verifiedFacts}
                      inferences={rep.summary.inferences}
                      recommendations={rep.summary.recommendations}
                      unknowns={rep.summary.unknowns}
                      citations={rep.summary.citations}
                    />
                  )}
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
