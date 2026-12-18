import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Braces, Clock, Play, RefreshCw, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertBanner, Badge, Button, Card, CardTitle, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  executeGraphqlQuery,
  fetchKnowledgeStatus,
  searchKnowledge,
  syncAllIntegrations,
  type KnowledgePassage,
} from '../lib/api';

const PRESET_GRAPHQL_QUERIES: Array<{ label: string; query: string }> = [
  {
    label: 'Workspace Snapshot',
    query: `query WorkspaceSnapshot {
  viewer {
    email
    role
  }
  overview {
    planCode
    monthlyAiRequests
    monthlyAiLimit
    pendingApprovals
    activeConnections
  }
  knowledgeStatus {
    totalItems
    totalChunks
    providers {
      provider
      items
      chunks
    }
  }
}`,
  },
  {
    label: 'Workflows & Reports',
    query: `query RecentWorkflowsAndReports {
  workflows(limit: 5) {
    id
    workflowType
    status
    latencyMs
    createdAt
  }
  reports(limit: 5) {
    id
    sourceType
    title
    status
    model
  }
}`,
  },
  {
    label: 'Connections & Approvals',
    query: `query ConnectionsAndApprovals {
  connections {
    id
    provider
    displayName
    status
    lastSyncedAt
  }
  approvals(limit: 5) {
    id
    toolName
    status
    expiresAt
  }
}`,
  },
];

export function KnowledgePage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'search' | 'graphql'>('search');
  const [queryText, setQueryText] = useState('');
  const [results, setResults] = useState<KnowledgePassage[]>([]);
  const [searching, setSearching] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [graphqlSource, setGraphqlSource] = useState(PRESET_GRAPHQL_QUERIES[0]!.query);
  const [graphqlOutput, setGraphqlOutput] = useState<string | null>(null);
  const [graphqlError, setGraphqlError] = useState<string | null>(null);
  const [runningGraphql, setRunningGraphql] = useState(false);

  const statusQuery = useQuery({
    queryKey: ['knowledge-status', session?.activeOrganization.id],
    queryFn: () => fetchKnowledgeStatus(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (!session || !queryText.trim()) return;
    setSearching(true);
    try {
      const res = await searchKnowledge(apiBaseUrl, session.token, queryText.trim());
      setResults(res.passages);
    } finally {
      setSearching(false);
    }
  }

  async function handleSyncAll() {
    if (!session) return;
    setSyncingAll(true);
    setNotice(null);
    try {
      const res = await syncAllIntegrations(apiBaseUrl, session.token);
      await queryClient.invalidateQueries({ queryKey: ['knowledge-status'] });
      setNotice(
        `Sync sweep complete: ${res.succeeded}/${res.attempted} connections (${res.chunkCount} chunks indexed).`,
      );
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleRunGraphql() {
    if (!session || !graphqlSource.trim()) return;
    setRunningGraphql(true);
    setGraphqlError(null);
    try {
      const res = await executeGraphqlQuery(apiBaseUrl, session.token, graphqlSource);
      setGraphqlOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setGraphqlError(err instanceof Error ? err.message : 'GraphQL execution failed');
    } finally {
      setRunningGraphql(false);
    }
  }

  const autoSyncMins = statusQuery.data?.autoSyncIntervalMinutes ?? 15;
  const chartData = (['jira', 'slack', 'google_drive', 'github'] as const).map((provider) => ({
    provider,
    items: statusQuery.data?.itemsByProvider[provider] ?? 0,
    chunks: statusQuery.data?.chunksByProvider[provider] ?? 0,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Knowledge & Synchronization Status"
        description="Hybrid pgvector + lexical index and tenant-isolated GraphQL API."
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
              {syncingAll ? 'Syncing…' : 'Sync All Now'}
            </Button>
          </div>
        }
      />

      {notice && <AlertBanner tone="success">{notice}</AlertBanner>}

      {statusQuery.data && (
        <div className="grid gap-4 sm:grid-cols-4">
          {(['jira', 'slack', 'google_drive', 'github'] as const).map((provider) => (
            <div key={provider} className="orbit-surface rounded-xl p-4">
              <p className="orbit-accent font-mono text-xs font-semibold uppercase">{provider}</p>
              <p className="mt-1.5 text-2xl font-bold orbit-text-primary">
                {statusQuery.data.itemsByProvider[provider] ?? 0} items
              </p>
              <p className="text-xs orbit-text-secondary">
                {statusQuery.data.chunksByProvider[provider] ?? 0} vector chunks
              </p>
            </div>
          ))}
        </div>
      )}

      {statusQuery.data && (
        <Card as="section">
          <CardTitle className="mb-3">Indexed Corpus Distribution</CardTitle>
          <div className="h-44 w-full min-w-[240px]">
            <ResponsiveContainer width="100%" height={170}>
              <BarChart data={chartData} margin={{ top: 6, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="provider" tick={{ fontSize: 11, fill: '#6e7381' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#6e7381' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(148,163,184,0.25)',
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey="items"
                  name="Items"
                  fill="var(--accent-primary)"
                  radius={[5, 5, 0, 0]}
                />
                <Bar dataKey="chunks" name="Chunks" fill="#10b981" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      <div
        className="orbit-subsurface inline-flex rounded-xl p-1"
        role="tablist"
        aria-label="Knowledge and API Views"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'search'}
          onClick={() => setTab('search')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
            tab === 'search'
              ? 'orbit-accent-bg shadow-xs'
              : 'orbit-text-secondary hover:text-[var(--text-primary)]'
          }`}
        >
          <Search className="h-3.5 w-3.5" />
          Vector Search
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'graphql'}
          onClick={() => setTab('graphql')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
            tab === 'graphql'
              ? 'orbit-accent-bg shadow-xs'
              : 'orbit-text-secondary hover:text-[var(--text-primary)]'
          }`}
        >
          <Braces className="h-3.5 w-3.5" />
          GraphQL Explorer
        </button>
      </div>

      {tab === 'search' ? (
        <Card as="section">
          <CardTitle className="mb-3">Permission-Aware Knowledge Search</CardTitle>
          <form onSubmit={(e) => void handleSearch(e)} className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search indexed issues, Slack messages, Drive docs, and PRs…"
              className="min-w-[260px] flex-1 rounded-xl px-3.5 py-2 text-sm"
            />
            <Button type="submit" disabled={searching}>
              {searching ? 'Searching…' : 'Search'}
            </Button>
          </form>

          <ul className="mt-4 space-y-2.5">
            {results.map((p) => (
              <li key={p.chunkId} className="orbit-subsurface rounded-xl p-3.5 text-sm">
                <div className="flex items-center justify-between text-xs orbit-text-muted">
                  <span className="orbit-accent font-mono font-semibold uppercase">
                    {p.provider} · {p.sourceRef}
                  </span>
                  <Badge tone="info">score {p.score}</Badge>
                </div>
                <p className="mt-1 font-semibold orbit-text-primary">{p.title}</p>
                <p className="mt-1 orbit-text-secondary">{p.content}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card as="section" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>GraphQL API Explorer</CardTitle>
              <p className="text-xs orbit-text-secondary">
                Executes strictly tenant-isolated GraphQL queries against{' '}
                <code className="font-mono">POST /api/v1/graphql</code>.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_GRAPHQL_QUERIES.map((preset) => (
                <Button
                  key={preset.label}
                  variant="secondary"
                  size="sm"
                  onClick={() => setGraphqlSource(preset.query)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              <textarea
                aria-label="GraphQL Query"
                rows={12}
                value={graphqlSource}
                onChange={(e) => setGraphqlSource(e.target.value)}
                className="w-full rounded-xl p-3 font-mono text-xs"
              />
              <Button disabled={runningGraphql} onClick={() => void handleRunGraphql()}>
                <Play className="h-3.5 w-3.5" />
                {runningGraphql ? 'Running Query…' : 'Execute Query'}
              </Button>
            </div>

            <div className="space-y-2">
              {graphqlError && <AlertBanner tone="error">{graphqlError}</AlertBanner>}
              <pre className="orbit-subsurface max-h-80 min-h-[220px] overflow-auto rounded-xl p-3 font-mono text-xs orbit-text-primary">
                {graphqlOutput ?? '// Click "Execute Query" to inspect live workspace GraphQL JSON'}
              </pre>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
