import { useQuery } from '@tanstack/react-query';
import { Activity, Bot, CheckCircle2, Plug } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SystemHealthCard } from '../components/SystemHealthCard';
import {
  AlertBanner,
  Badge,
  Card,
  CardTitle,
  PageHeader,
  ProgressBar,
  StatCard,
  statusToBadgeTone,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { fetchDashboardOverview } from '../lib/api';

export function DashboardPage() {
  const { apiBaseUrl, session } = useAuth();

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', session?.activeOrganization.id],
    queryFn: () => fetchDashboardOverview(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const data = overviewQuery.data;

  const telemetryData = data
    ? [
        { metric: 'Completed', count: data.workflows.completed },
        { metric: 'Awaiting', count: data.workflows.awaitingApproval },
        { metric: 'Failed', count: data.workflows.failed },
        { metric: 'Cancelled', count: data.workflows.cancelled },
        { metric: 'Apps', count: data.connections.reduce((s, c) => s + c.count, 0) },
      ]
    : [];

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
            <Link
              to="/workflows"
              className="orbit-accent-bg rounded-xl px-3.5 py-2 text-sm font-semibold transition"
            >
              New Workflow
            </Link>
            <Link
              to="/approvals"
              className="orbit-subsurface rounded-xl px-3.5 py-2 text-sm font-semibold orbit-text-primary transition hover:border-[var(--accent-primary)]"
            >
              Approval Center
            </Link>
          </>
        }
      />

      {overviewQuery.isPending && (
        <p className="text-sm orbit-text-secondary">Loading workspace KPIs…</p>
      )}
      {overviewQuery.error && <AlertBanner tone="error">{overviewQuery.error.message}</AlertBanner>}

      {data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Connected Apps"
            value={data.connections.reduce((sum, c) => sum + c.count, 0)}
            subtext={
              data.connections.map((c) => `${c.provider}: ${c.count}`).join(' · ') || 'None yet'
            }
            icon={<Plug className="h-4 w-4" />}
          />

          <StatCard
            label="Pending Approvals"
            value={data.pendingApprovals}
            subtext="Awaiting human sign-off before external writes"
            accentClass="text-amber-500"
            icon={<CheckCircle2 className="h-4 w-4" />}
          />

          <StatCard
            label="Workflow Health"
            value={`${Math.round(data.workflows.completionRate * 100)}% success`}
            subtext={`${data.workflows.total} total · ${data.workflows.failed} failed · ${data.workflows.cancelled} cancelled`}
            icon={<Activity className="h-4 w-4" />}
          />

          <StatCard
            label="AI Usage & Latency"
            value={`${data.aiMetrics.monthlyAiRequests} / ${data.aiMetrics.monthlyAiLimit}`}
            subtext={
              <div className="space-y-1.5">
                <ProgressBar
                  value={data.aiMetrics.monthlyAiRequests}
                  max={data.aiMetrics.monthlyAiLimit}
                />
                <span>
                  Avg {data.aiMetrics.avgLatencyMs} ms · Est. $
                  {data.aiMetrics.estimatedCostUsd.toFixed(4)}
                  {data.aiMetrics.aiProvider ? ` · ${data.aiMetrics.aiProvider}` : ''}
                </span>
              </div>
            }
            icon={<Bot className="h-4 w-4" />}
          />
        </div>
      )}

      {data && (
        <div className="grid gap-6 lg:grid-cols-5">
          <Card as="section" className="lg:col-span-2">
            <CardTitle className="mb-3">Operations Telemetry</CardTitle>
            <div className="h-52 w-full min-w-[200px]">
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={telemetryData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#6e7381' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#6e7381' }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid rgba(148,163,184,0.25)',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="count" fill="var(--accent-primary)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card as="section" className="lg:col-span-3">
            <CardTitle className="mb-3">Recent Workflows &amp; Reports</CardTitle>
            {data.recentWorkflows.length === 0 ? (
              <p className="text-sm orbit-text-muted">
                No workflow runs yet. Connect Jira or launch a triage workflow to see reports here.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {data.recentWorkflows.map((wf) => (
                  <li
                    key={wf.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-semibold orbit-text-primary">{wf.workflowType}</span>
                      <Badge tone={statusToBadgeTone(wf.status)}>{wf.status}</Badge>
                    </div>
                    <div className="flex items-center gap-3 text-xs orbit-text-secondary">
                      {wf.latencyMs !== null && (
                        <span className="font-mono">{wf.latencyMs} ms</span>
                      )}
                      <Link to="/reports" className="orbit-accent font-medium hover:underline">
                        View Report
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <SystemHealthCard apiBaseUrl={apiBaseUrl} />
    </div>
  );
}
