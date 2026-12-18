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
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-xs"
            >
              <div>
                <strong className="text-slate-900">{evt.action}</strong> ·{' '}
                <span className="text-slate-600">{evt.resourceType}</span>
              </div>
              <div className="font-mono text-xs text-slate-500">{evt.createdAt}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
