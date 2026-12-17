import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { fetchSystemStatus } from '../lib/api';

export function SystemHealthCard({ apiBaseUrl }: { apiBaseUrl: string }) {
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ['system-status', apiBaseUrl],
    queryFn: () => fetchSystemStatus(apiBaseUrl),
  });

  return (
    <section
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      aria-labelledby="system-status-heading"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="system-status-heading" className="text-base font-semibold text-slate-900">
          System Health &amp; Readiness
        </h2>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isPending || isFetching}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {isPending || isFetching ? 'Checking…' : 'Refresh status'}
        </button>
      </div>

      {isPending && (
        <p className="text-sm text-slate-600" aria-live="polite">
          Checking API and infrastructure dependencies…
        </p>
      )}

      {error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
          role="alert"
        >
          <strong>Connection error:</strong>{' '}
          {error instanceof Error ? error.message : 'Unable to reach OrbitDesk API.'}
        </div>
      )}

      {data && !isPending && (
        <div className="space-y-4">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs font-medium uppercase text-slate-500">API Service</dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                <span className="mr-1.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                  {data.health.status}
                </span>
                {data.health.service} v{data.health.version}
              </dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs font-medium uppercase text-slate-500">Readiness</dt>
              <dd className="mt-1 text-sm font-medium">
                <span
                  className={
                    data.readiness.status === 'ready'
                      ? 'inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800'
                      : 'inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800'
                  }
                >
                  {data.readiness.status}
                </span>
              </dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs font-medium uppercase text-slate-500">Request ID</dt>
              <dd className="mt-1 truncate text-xs font-mono text-slate-700">{data.requestId}</dd>
            </div>
          </dl>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Dependencies
            </h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {Object.entries(data.readiness.dependencies).map(([name, dep]) => (
                <li
                  key={name}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                >
                  <span className="font-semibold text-slate-800">{name}</span>
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        dep.status === 'ok'
                          ? 'rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800'
                          : 'rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800'
                      }
                    >
                      {dep.status}
                    </span>
                    <span className="text-xs text-slate-500">{dep.latencyMs} ms</span>
                  </div>
                  {dep.message && <p className="w-full text-xs text-red-700">{dep.message}</p>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
