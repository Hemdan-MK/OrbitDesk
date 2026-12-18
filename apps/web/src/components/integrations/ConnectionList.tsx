import type { IntegrationProvider } from '@orbitdesk/contracts';
import type { IntegrationConnectionSummary } from '../../lib/api';
import { Badge, Button, Card, CardTitle } from '../ui';

export function ConnectionList({
  connections,
  busyId,
  onSync,
  onDisconnect,
}: {
  connections: IntegrationConnectionSummary[];
  busyId: string | null;
  onSync: (provider: IntegrationProvider, connectionId: string) => void;
  onDisconnect: (connectionId: string) => void;
}) {
  return (
    <Card as="section">
      <CardTitle className="mb-3">Active Connections ({connections.length})</CardTitle>
      {connections.length === 0 ? (
        <p className="text-sm text-slate-500">
          No integrations connected yet. Connect Jira, Slack, Google Drive, or GitHub above.
        </p>
      ) : (
        <ul className="space-y-2">
          {connections.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold uppercase text-indigo-700">{c.provider}</span>{' '}
                <span>·</span> <span className="font-medium text-slate-900">{c.displayName}</span>{' '}
                <Badge tone={c.lastSyncedAt ? 'success' : 'neutral'}>
                  {c.lastSyncedAt ? `Last synced: ${c.lastSyncedAt}` : 'Not yet synced'}
                </Badge>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busyId === c.id}
                  onClick={() => onSync(c.provider, c.id)}
                >
                  {busyId === c.id ? 'Syncing…' : 'Sync'}
                </Button>
                <Button variant="danger" size="sm" onClick={() => onDisconnect(c.id)}>
                  Disconnect
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
