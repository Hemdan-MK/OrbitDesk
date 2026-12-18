import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { ConnectionList } from '../components/integrations/ConnectionList';
import { IntegrationConnectForm } from '../components/integrations/IntegrationConnectForm';
import { SyncedIssuesList } from '../components/integrations/SyncedIssuesList';
import { AlertBanner, Badge, Button, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  deleteConnection,
  fetchIntegrations,
  fetchJiraIssues,
  fetchKnowledgeStatus,
  syncAllIntegrations,
  syncConnection,
} from '../lib/api';

export function IntegrationsPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);

  const connectionsQuery = useQuery({
    queryKey: ['integrations', session?.activeOrganization.id],
    queryFn: () => fetchIntegrations(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const issuesQuery = useQuery({
    queryKey: ['jira-issues', session?.activeOrganization.id],
    queryFn: () => fetchJiraIssues(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const statusQuery = useQuery({
    queryKey: ['knowledge-status', session?.activeOrganization.id],
    queryFn: () => fetchKnowledgeStatus(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['integrations'] }),
      queryClient.invalidateQueries({ queryKey: ['jira-issues'] }),
      queryClient.invalidateQueries({ queryKey: ['knowledge-status'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] }),
    ]);
  }

  async function handleSyncAll() {
    if (!session) return;
    setSyncingAll(true);
    setError(null);
    setNotice(null);
    try {
      const res = await syncAllIntegrations(apiBaseUrl, session.token);
      await refreshAll();
      setNotice(
        `Synced ${res.succeeded}/${res.attempted} connections (${res.syncedCount} items, ${res.chunkCount} chunks).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync-all failed');
    } finally {
      setSyncingAll(false);
    }
  }

  const autoSyncMins = statusQuery.data?.autoSyncIntervalMinutes ?? 15;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connected Applications"
        description="Connect Jira, Slack, Google Drive, and GitHub with AES-256-GCM encrypted credentials."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="info">
              <Clock className="mr-1 h-3 w-3" />
              {autoSyncMins > 0 ? `Auto-Sync: Every ${autoSyncMins}m` : 'Auto-Sync: Off'}
            </Badge>
            <Button
              variant="secondary"
              size="sm"
              disabled={syncingAll}
              onClick={() => void handleSyncAll()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              {syncingAll ? 'Syncing All…' : 'Sync All Now'}
            </Button>
          </div>
        }
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}
      {notice && <AlertBanner tone="success">{notice}</AlertBanner>}

      {session && (
        <IntegrationConnectForm
          apiBaseUrl={apiBaseUrl}
          token={session.token}
          onConnected={refreshAll}
        />
      )}

      <ConnectionList
        connections={connectionsQuery.data?.connections ?? []}
        busyId={busyId}
        onSync={(provider, id) => {
          if (!session) return;
          setBusyId(id);
          setError(null);
          setNotice(null);
          void syncConnection(apiBaseUrl, session.token, provider, id)
            .then(refreshAll)
            .catch((err) => setError(err instanceof Error ? err.message : 'Sync failed'))
            .finally(() => setBusyId(null));
        }}
        onDisconnect={(id) => {
          if (!session) return;
          setError(null);
          setNotice(null);
          void deleteConnection(apiBaseUrl, session.token, id)
            .then(refreshAll)
            .catch((err) => setError(err instanceof Error ? err.message : 'Disconnect failed'));
        }}
      />

      <SyncedIssuesList issues={issuesQuery.data?.issues ?? []} />
    </div>
  );
}
