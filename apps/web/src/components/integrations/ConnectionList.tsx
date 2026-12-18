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
        <p className="text-sm orbit-text-muted">
          No integrations connected yet. Connect Jira, Slack, Google Drive, or GitHub above.
        </p>
      ) : (
        <ul className="space-y-2">
          {connections.map((c) => (
            <li
              key={c.id}
              className="orbit-subsurface flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold uppercase text-cyan-400">
                  {c.provider}
                </span>{' '}
                <span className="orbit-text-muted">·</span>{' '}
                <span className="font-medium orbit-text-primary">{c.displayName}</span>{' '}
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
