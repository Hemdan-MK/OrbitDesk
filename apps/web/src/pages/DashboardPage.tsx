import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { SystemHealthCard } from '../components/SystemHealthCard';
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Operations Dashboard</h1>
          <p className="text-sm text-slate-600">
            Organization: <strong>{session?.activeOrganization.name}</strong> · Role:{' '}
            <span className="font-mono">{session?.activeOrganization.role}</span>
          </p>
        </div>
        <div className="flex gap-2">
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
        </div>
      </div>

      {overviewQuery.isPending && <p className="text-sm text-slate-600">Loading workspace KPIs…</p>}
      {overviewQuery.error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          {overviewQuery.error.message}
        </div>
      )}

      {data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase text-slate-500">Connected Apps</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {data.connections.reduce((sum, c) => sum + c.count, 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {data.connections.map((c) => `${c.provider}: ${c.count}`).join(' · ') || 'None yet'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase text-slate-500">Pending Approvals</p>
            <p className="mt-1 text-2xl font-bold text-amber-700">{data.pendingApprovals}</p>
            <p className="mt-1 text-xs text-slate-500">
              Awaiting human sign-off before external writes
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase text-slate-500">Workflow Health</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {Math.round(data.workflows.completionRate * 100)}% success
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {data.workflows.total} total · {data.workflows.failed} failed ·{' '}
              {data.workflows.cancelled} cancelled
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase text-slate-500">AI Usage &amp; Latency</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {data.aiMetrics.monthlyAiRequests} / {data.aiMetrics.monthlyAiLimit}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Avg {data.aiMetrics.avgLatencyMs} ms · Est. $
              {data.aiMetrics.estimatedCostUsd.toFixed(4)}
            </p>
          </div>
        </div>
      )}

      {data && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Recent Workflows &amp; Reports
          </h2>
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
                  <div>
                    <span className="font-semibold text-slate-800">{wf.workflowType}</span>{' '}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {wf.status}
                    </span>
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
        </section>
      )}

      <SystemHealthCard apiBaseUrl={apiBaseUrl} />
    </div>
  );
}
