import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { fetchSystemStatus } from '../lib/api';
import { AlertBanner, Badge, Button, Card, statusToBadgeTone } from './ui';

export function SystemHealthCard({ apiBaseUrl }: { apiBaseUrl: string }) {
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ['system-status', apiBaseUrl],
    queryFn: () => fetchSystemStatus(apiBaseUrl),
  });

  return (
    <Card as="section" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="system-status-heading" className="text-base font-semibold orbit-text-primary">
          System Health &amp; Readiness
        </h2>
        <Button size="sm" onClick={() => void refetch()} disabled={isPending || isFetching}>
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          {isPending || isFetching ? 'Checking…' : 'Refresh status'}
        </Button>
      </div>

      {isPending && (
        <p className="text-sm orbit-text-secondary" aria-live="polite">
          Checking API and infrastructure dependencies…
        </p>
      )}

      {error && (
        <AlertBanner tone="error">
          <strong>Connection error:</strong>{' '}
          {error instanceof Error ? error.message : 'Unable to reach OrbitDesk API.'}
        </AlertBanner>
      )}

      {data && !isPending && (
        <div className="space-y-4" aria-labelledby="system-status-heading">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="orbit-subsurface rounded-xl p-3">
              <dt className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                API Service
              </dt>
              <dd className="mt-1.5 flex items-center gap-2 text-sm font-medium orbit-text-primary">
                <Badge tone="success">{data.health.status}</Badge>
                <span>
                  {data.health.service} v{data.health.version}
                </span>
              </dd>
            </div>
            <div className="orbit-subsurface rounded-xl p-3">
              <dt className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                Readiness
              </dt>
              <dd className="mt-1.5 text-sm font-medium">
                <Badge tone={statusToBadgeTone(data.readiness.status)}>
                  {data.readiness.status}
                </Badge>
              </dd>
            </div>
            <div className="orbit-subsurface rounded-xl p-3">
              <dt className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                Request ID
              </dt>
              <dd className="mt-1.5 truncate font-mono text-xs orbit-text-secondary">
                {data.requestId}
              </dd>
            </div>
          </dl>

          <div>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
              Dependencies
            </h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {Object.entries(data.readiness.dependencies).map(([name, dep]) => (
                <li
                  key={name}
                  className="orbit-subsurface flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm"
                >
                  <span className="font-semibold orbit-text-primary">{name}</span>
                  <div className="flex items-center gap-2">
                    <Badge tone={dep.status === 'ok' ? 'success' : 'danger'}>{dep.status}</Badge>
                    <span className="font-mono text-xs orbit-text-secondary">
                      {dep.latencyMs} ms
                    </span>
                  </div>
                  {dep.message && <p className="w-full text-xs text-red-500">{dep.message}</p>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}
