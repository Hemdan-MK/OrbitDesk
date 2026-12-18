import { useQuery } from '@tanstack/react-query';
import { Activity, Bot, CheckCircle2, Plug } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SystemHealthCard } from '../components/SystemHealthCard';
import {
  AlertBanner,
  Badge,
  Card,
  CardTitle,
  PageHeader,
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations Dashboard"
        description={
          <>
            Organization: <strong>{session?.activeOrganization.name}</strong> · Role:{' '}
            <span className="font-mono">{session?.activeOrganization.role}</span>
          </>
        }
        actions={
          <>
            <Link
              to="/workflows"
              className="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              New Workflow
            </Link>
            <Link
              to="/approvals"
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Approval Center
            </Link>
          </>
        }
      />

      {overviewQuery.isPending && <p className="text-sm text-slate-600">Loading workspace KPIs…</p>}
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
            accentClass="text-amber-700"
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
            subtext={`Avg ${data.aiMetrics.avgLatencyMs} ms · Est. $${data.aiMetrics.estimatedCostUsd.toFixed(4)}${data.aiMetrics.aiProvider ? ` · ${data.aiMetrics.aiProvider}` : ''}`}
            icon={<Bot className="h-4 w-4" />}
          />
        </div>
      )}

      {data && (
        <Card as="section">
          <CardTitle className="mb-3">Recent Workflows &amp; Reports</CardTitle>
          {data.recentWorkflows.length === 0 ? (
            <p className="text-sm text-slate-500">
              No workflow runs yet. Connect Jira or launch a triage workflow to see reports here.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {data.recentWorkflows.map((wf) => (
                <li
                  key={wf.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800">{wf.workflowType}</span>
                    <Badge tone={statusToBadgeTone(wf.status)}>{wf.status}</Badge>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    {wf.latencyMs !== null && <span>{wf.latencyMs} ms</span>}
                    <Link to="/reports" className="font-medium text-indigo-600 hover:underline">
                      View Report
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <SystemHealthCard apiBaseUrl={apiBaseUrl} />
    </div>
  );
}
