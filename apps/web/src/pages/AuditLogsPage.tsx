import { useQuery } from '@tanstack/react-query';
import { AlertBanner, EmptyState, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { fetchAuditEvents } from '../lib/api';

export function AuditLogsPage() {
  const { apiBaseUrl, session } = useAuth();
  const auditQuery = useQuery({
    queryKey: ['audit-events', session?.activeOrganization.id],
    queryFn: () => fetchAuditEvents(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const events = auditQuery.data?.events ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description="Append-only tenant-scoped audit trail for authentication, integrations, approvals, and billing."
      />

      {auditQuery.error && <AlertBanner tone="error">{auditQuery.error.message}</AlertBanner>}

      {!auditQuery.isPending && !auditQuery.error && events.length === 0 ? (
        <EmptyState message="No audit events recorded yet." />
      ) : (
        <ul className="space-y-2">
          {events.map((evt) => (
            <li
              key={evt.id}
              className="orbit-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm"
            >
              <div>
                <strong className="font-mono text-cyan-400">{evt.action}</strong>{' '}
                <span className="orbit-text-muted">·</span>{' '}
                <span className="orbit-text-secondary">{evt.resourceType}</span>
              </div>
              <div className="font-mono text-xs orbit-text-muted">{evt.createdAt}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
