import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, RefreshCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { AlertBanner, Badge, Button, Card, CardTitle, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  fetchKnowledgeStatus,
  searchKnowledge,
  syncAllIntegrations,
  type KnowledgePassage,
} from '../lib/api';

export function KnowledgePage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [queryText, setQueryText] = useState('');
  const [results, setResults] = useState<KnowledgePassage[]>([]);
  const [searching, setSearching] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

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

  const autoSyncMins = statusQuery.data?.autoSyncIntervalMinutes ?? 15;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Knowledge & Synchronization Status"
        description="Hybrid pgvector + lexical index scoped strictly to your organization and source ACLs."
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
              <p className="font-mono text-xs font-semibold uppercase text-cyan-400">{provider}</p>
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
                <span className="font-mono font-semibold uppercase text-cyan-400">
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
    </div>
  );
}
