import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Bot,
  CheckCircle2,
  Database,
  GitBranch,
  Layers,
  Plug,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardTitle,
  PageHeader,
  StatCard,
  statusToBadgeTone,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  fetchAuditEvents,
  fetchDashboardOverview,
  fetchKnowledgeStatus,
  fetchToolExecutions,
  syncAllIntegrations,
} from '../lib/api';

const PROVIDER_META: Array<{ id: string; label: string; dotClass: string }> = [
  { id: 'jira', label: 'Jira', dotClass: 'bg-blue-500' },
  { id: 'slack', label: 'Slack', dotClass: 'bg-violet-500' },
  { id: 'google_drive', label: 'Google Drive', dotClass: 'bg-emerald-500' },
  { id: 'github', label: 'GitHub', dotClass: 'bg-slate-600' },
];

function formatWorkflowName(type: string): string {
  if (type === 'jira_triage_and_followup') return 'Jira Triage & Follow-up';
  return type.replaceAll('_', ' ');
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return 'Not synced yet';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DashboardPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [syncNotice, setSyncNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [syncingAll, setSyncingAll] = useState(false);

  const canReadAudit =
    session?.activeOrganization.role === 'owner' || session?.activeOrganization.role === 'admin';

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', session?.activeOrganization.id],
    queryFn: () => fetchDashboardOverview(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const knowledgeQuery = useQuery({
    queryKey: ['knowledge-status', session?.activeOrganization.id],
    queryFn: () => fetchKnowledgeStatus(apiBaseUrl, session!.token),
    enabled: Boolean(session),
    retry: false,
  });

  const toolsQuery = useQuery({
    queryKey: ['tool-executions', session?.activeOrganization.id],
    queryFn: () => fetchToolExecutions(apiBaseUrl, session!.token),
    enabled: Boolean(session),
    retry: false,
  });

  const auditQuery = useQuery({
    queryKey: ['dashboard-audit-preview', session?.activeOrganization.id],
    queryFn: () => fetchAuditEvents(apiBaseUrl, session!.token, 5),
    enabled: Boolean(session && canReadAudit),
    retry: false,
  });

  const data = overviewQuery.data;
  const knowledge = knowledgeQuery.data;
  const executions = toolsQuery.data?.executions ?? [];
  const pendingQueue = executions.filter(
    (e) => e.status === 'pending_approval' || e.status === 'approved',
  );
  const recentAudit = auditQuery.data?.events ?? [];

  const totalConnections = data ? data.connections.reduce((sum, c) => sum + c.count, 0) : 0;
  const itemsByProvider = knowledge?.itemsByProvider ?? {};
  const chunksByProvider = knowledge?.chunksByProvider ?? {};
  const knowledgeConnections = knowledge?.connections ?? [];
  const totalItems = Object.values(itemsByProvider).reduce((sum, n) => sum + n, 0);
  const totalChunks = Object.values(chunksByProvider).reduce((sum, n) => sum + n, 0);

  const telemetryData = data
    ? [
        { metric: 'Completed', count: data.workflows.completed },
        { metric: 'Awaiting', count: data.workflows.awaitingApproval },
        { metric: 'Failed', count: data.workflows.failed },
        { metric: 'Cancelled', count: data.workflows.cancelled },
        { metric: 'Apps', count: totalConnections },
      ]
    : [];

  async function handleSyncAll() {
    if (!session) return;
    setSyncingAll(true);
    setSyncNotice(null);
    try {
      const res = await syncAllIntegrations(apiBaseUrl, session.token);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['knowledge-status'] }),
        queryClient.invalidateQueries({ queryKey: ['integrations'] }),
      ]);
      setSyncNotice({
        tone: 'success',
        text: `Synced ${res.succeeded} of ${res.attempted} source${res.attempted === 1 ? '' : 's'} (${res.syncedCount} items, ${res.chunkCount} chunks).`,
      });
    } catch (err) {
      setSyncNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to sync connected applications.',
      });
    } finally {
      setSyncingAll(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations Dashboard"
        description={
          <>
            Organization:{' '}
            <strong className="orbit-text-primary">{session?.activeOrganization.name}</strong> ·
            Role: <span className="orbit-accent font-mono">{session?.activeOrganization.role}</span>
          </>
        }
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={syncingAll || totalConnections === 0}
              onClick={() => void handleSyncAll()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              {syncingAll ? 'Syncing…' : 'Sync All Apps'}
            </Button>
            <Link
              to="/assistant"
              className="orbit-subsurface inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold orbit-text-primary transition hover:border-[var(--accent-primary)]"
            >
              <Bot className="h-3.5 w-3.5 orbit-accent" />
              Ask Assistant
            </Link>
            <Link
              to="/workflows"
              className="orbit-accent-bg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition"
            >
              <GitBranch className="h-3.5 w-3.5" />
              New Workflow
            </Link>
            <Link
              to="/approvals"
              className="orbit-subsurface inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold orbit-text-primary transition hover:border-[var(--accent-primary)]"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-amber-500" />
              Approval Center
            </Link>
          </>
        }
      />

      {syncNotice && <AlertBanner tone={syncNotice.tone}>{syncNotice.text}</AlertBanner>}

      {overviewQuery.isPending && (
        <p className="text-sm orbit-text-secondary">Loading workspace KPIs…</p>
      )}
      {overviewQuery.error && <AlertBanner tone="error">{overviewQuery.error.message}</AlertBanner>}

      {data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Connected Apps"
            value={totalConnections}
            subtext={
              data.connections.map((c) => `${c.provider}: ${c.count}`).join(' · ') ||
              'Connect Jira, Slack, Drive, or GitHub'
            }
            icon={<Plug className="h-4 w-4" />}
          />

          <StatCard
            label="Indexed Knowledge"
            value={totalItems}
            subtext={`${totalChunks} vector chunks · Syncs every ${knowledge?.autoSyncIntervalMinutes ?? 15}m`}
            icon={<Database className="h-4 w-4" />}
          />

          <StatCard
            label="Pending Approvals"
            value={data.pendingApprovals}
            subtext={
              <Link
                to="/approvals"
                className="orbit-accent inline-flex items-center gap-1 font-medium hover:underline"
              >
                {data.pendingApprovals > 0
                  ? 'Awaiting sign-off before external writes'
                  : 'All write gates reviewed'}{' '}
                <ArrowRight className="h-3 w-3" />
              </Link>
            }
            accentClass="text-amber-500"
            icon={<CheckCircle2 className="h-4 w-4" />}
          />

          <StatCard
            label="Workflow Health"
            value={`${Math.round(data.workflows.completionRate * 100)}% success`}
            subtext={`${data.workflows.total} total · ${data.workflows.failed} failed · ${data.workflows.cancelled} cancelled`}
            icon={<Activity className="h-4 w-4" />}
          />
        </div>
      )}

      {data && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card as="section" className="space-y-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Operations Telemetry</CardTitle>
              <Link to="/knowledge" className="orbit-accent text-xs font-medium hover:underline">
                Knowledge Index →
              </Link>
            </div>
            <div className="h-48 w-full min-w-[200px]">
              <ResponsiveContainer width="100%" height={188}>
                <BarChart data={telemetryData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#6e7381' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#6e7381' }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 14,
                      border: '1px solid rgba(255,255,255,0.4)',
                      backgroundColor: 'var(--bg-surface-solid)',
                      color: 'var(--text-primary)',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="count" fill="var(--accent-primary)" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {knowledge && (
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                  Vector Chunks by Source
                </p>
                <div className="space-y-1.5">
                  {PROVIDER_META.map((p) => {
                    const chunks = chunksByProvider[p.id] ?? 0;
                    const pct = totalChunks > 0 ? Math.round((chunks / totalChunks) * 100) : 0;
                    return (
                      <div key={p.id} className="flex items-center gap-2.5 text-xs">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${p.dotClass}`} />
                        <span className="w-24 shrink-0 font-medium orbit-text-secondary">
                          {p.label}
                        </span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-500/15">
                          <div
                            className="orbit-accent-bg h-full rounded-full transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-12 text-right font-mono orbit-text-primary">
                          {chunks}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          <Card as="section" className="flex flex-col justify-between space-y-4 lg:col-span-7">
            <div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <CardTitle>Recent Workflows &amp; Reports</CardTitle>
                <Link to="/workflows" className="orbit-accent text-xs font-medium hover:underline">
                  Open Hub →
                </Link>
              </div>
              {data.recentWorkflows.length === 0 ? (
                <div className="orbit-subsurface rounded-2xl p-5 text-sm orbit-text-secondary">
                  No workflow runs yet. Launch a Jira triage workflow to correlate cross-platform
                  signals and stage follow-up tasks for approval.
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {data.recentWorkflows.map((wf) => (
                    <li
                      key={wf.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold orbit-text-primary">
                            {formatWorkflowName(wf.workflowType)}
                          </span>
                          <Badge tone={statusToBadgeTone(wf.status)}>{wf.status}</Badge>
                        </div>
                        <p className="text-xs orbit-text-muted">{formatShortTime(wf.createdAt)}</p>
                      </div>
                      <div className="flex items-center gap-3 text-xs orbit-text-secondary">
                        {wf.latencyMs !== null && (
                          <span className="orbit-subsurface rounded-lg px-2 py-0.5 font-mono">
                            {wf.latencyMs} ms
                          </span>
                        )}
                        <Link
                          to="/reports"
                          className="orbit-accent inline-flex items-center gap-1 font-semibold hover:underline"
                        >
                          View Report <ArrowRight className="h-3 w-3" />
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      )}

      {data && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card as="section" className="space-y-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Connected Apps &amp; Sync Pulse</CardTitle>
              <Link to="/integrations" className="orbit-accent text-xs font-medium hover:underline">
                Manage →
              </Link>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
              {PROVIDER_META.map((provider) => {
                const conn = knowledgeConnections.find((c) => c.provider === provider.id);
                const countEntry = data.connections.find((c) => c.provider === provider.id);
                const isConnected = Boolean(conn || (countEntry && countEntry.count > 0));
                const syncedItems = itemsByProvider[provider.id] ?? 0;

                return (
                  <div
                    key={provider.id}
                    className="orbit-subsurface flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 rounded-full ${provider.dotClass}`} />
                        <span className="text-sm font-semibold orbit-text-primary">
                          {provider.label}
                        </span>
                        <Badge tone={isConnected ? 'success' : 'neutral'}>
                          {isConnected ? 'Connected' : 'Not Connected'}
                        </Badge>
                      </div>
                      <p className="mt-1 truncate text-xs orbit-text-muted">
                        {isConnected
                          ? `${syncedItems} items · Last sync ${formatShortTime(conn?.lastSyncedAt)}`
                          : 'Connect account in Connected Apps'}
                      </p>
                    </div>
                    <Link
                      to="/integrations"
                      className="orbit-accent shrink-0 text-xs font-semibold hover:underline"
                    >
                      {isConnected ? 'Inspect' : 'Connect'}
                    </Link>
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="space-y-6 lg:col-span-7">
            <Card as="section" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 orbit-accent" />
                  <CardTitle>Approval Queue &amp; Playbooks</CardTitle>
                </div>
                <Link to="/approvals" className="orbit-accent text-xs font-medium hover:underline">
                  Review Queue →
                </Link>
              </div>

              {pendingQueue.length > 0 ? (
                <ul className="space-y-2">
                  {pendingQueue.slice(0, 3).map((item) => (
                    <li
                      key={item.id}
                      className="orbit-subsurface flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Badge tone="warning">{item.status}</Badge>
                        <span className="font-mono font-semibold orbit-text-primary">
                          {item.toolName}
                        </span>
                      </div>
                      <Link to="/approvals" className="orbit-accent font-semibold hover:underline">
                        Approve or Reject →
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="orbit-subsurface flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs orbit-text-secondary">
                  <span>All external write actions are gated cleanly with zero backlog.</span>
                  <Badge tone="success">All Clear</Badge>
                </div>
              )}

              <div className="grid gap-2.5 pt-1 sm:grid-cols-3">
                <Link
                  to="/workflows"
                  className="orbit-subsurface orbit-card-hover block rounded-2xl p-3"
                >
                  <GitBranch className="h-4 w-4 orbit-accent" />
                  <p className="mt-2 text-xs font-semibold orbit-text-primary">Jira Triage Run</p>
                  <p className="mt-0.5 text-[11px] orbit-text-muted">
                    Analyze open project issues &amp; stage follow-up tasks
                  </p>
                </Link>
                <Link
                  to="/assistant"
                  className="orbit-subsurface orbit-card-hover block rounded-2xl p-3"
                >
                  <Sparkles className="h-4 w-4 orbit-accent" />
                  <p className="mt-2 text-xs font-semibold orbit-text-primary">
                    Cross-Tool Briefing
                  </p>
                  <p className="mt-0.5 text-[11px] orbit-text-muted">
                    Ask Gemini RAG across Jira, Slack, Drive &amp; GitHub
                  </p>
                </Link>
                <Link
                  to="/knowledge"
                  className="orbit-subsurface orbit-card-hover block rounded-2xl p-3"
                >
                  <Layers className="h-4 w-4 orbit-accent" />
                  <p className="mt-2 text-xs font-semibold orbit-text-primary">GraphQL Explorer</p>
                  <p className="mt-0.5 text-[11px] orbit-text-muted">
                    Query tenant metrics, reports, and indexed sources
                  </p>
                </Link>
              </div>
            </Card>

            {canReadAudit && recentAudit.length > 0 && (
              <Card as="section" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ScrollText className="h-4 w-4 orbit-accent" />
                    <CardTitle>Recent Workspace Activity</CardTitle>
                  </div>
                  <Link to="/audit" className="orbit-accent text-xs font-medium hover:underline">
                    Full Audit Trail →
                  </Link>
                </div>
                <ul className="divide-y divide-[var(--border-subtle)] text-xs">
                  {recentAudit.map((evt) => (
                    <li
                      key={evt.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="orbit-accent font-mono font-semibold">{evt.action}</span>
                        <span className="orbit-text-muted">·</span>
                        <span className="orbit-text-secondary">{evt.resourceType}</span>
                      </div>
                      <span className="font-mono orbit-text-muted">
                        {formatShortTime(evt.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
