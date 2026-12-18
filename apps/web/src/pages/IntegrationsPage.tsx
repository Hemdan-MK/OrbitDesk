import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ConnectionList } from '../components/integrations/ConnectionList';
import { IntegrationConnectForm } from '../components/integrations/IntegrationConnectForm';
import { SyncedIssuesList } from '../components/integrations/SyncedIssuesList';
import { AlertBanner, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { deleteConnection, fetchIntegrations, fetchJiraIssues, syncConnection } from '../lib/api';

export function IntegrationsPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['integrations'] }),
      queryClient.invalidateQueries({ queryKey: ['jira-issues'] }),
      queryClient.invalidateQueries({ queryKey: ['knowledge-status'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] }),
    ]);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connected Applications"
        description="Connect Jira, Slack, Google Drive, and GitHub with AES-256-GCM encrypted credentials."
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}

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
          void syncConnection(apiBaseUrl, session.token, provider, id)
            .then(refreshAll)
            .catch((err) => setError(err instanceof Error ? err.message : 'Sync failed'))
            .finally(() => setBusyId(null));
        }}
        onDisconnect={(id) => {
          if (!session) return;
          setError(null);
          void deleteConnection(apiBaseUrl, session.token, id)
            .then(refreshAll)
            .catch((err) => setError(err instanceof Error ? err.message : 'Disconnect failed'));
        }}
      />

      <SyncedIssuesList issues={issuesQuery.data?.issues ?? []} />
    </div>
  );
}
