import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Card, CardTitle, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { fetchKnowledgeStatus, searchKnowledge, type KnowledgePassage } from '../lib/api';

export function KnowledgePage() {
  const { apiBaseUrl, session } = useAuth();
  const [queryText, setQueryText] = useState('');
  const [results, setResults] = useState<KnowledgePassage[]>([]);
  const [searching, setSearching] = useState(false);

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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Knowledge & Synchronization Status"
        description="Hybrid pgvector + lexical index scoped strictly to your organization and source ACLs."
      />

      {statusQuery.data && (
        <div className="grid gap-4 sm:grid-cols-4">
          {(['jira', 'slack', 'google_drive', 'github'] as const).map((provider) => (
            <div
              key={provider}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <p className="text-xs font-semibold uppercase text-slate-500">{provider}</p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {statusQuery.data.itemsByProvider[provider] ?? 0} items
              </p>
              <p className="text-xs text-slate-500">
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
            className="min-w-[260px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <Button type="submit" disabled={searching}>
            {searching ? 'Searching…' : 'Search'}
          </Button>
        </form>

        <ul className="mt-4 space-y-2">
          {results.map((p) => (
            <li
              key={p.chunkId}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"
            >
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold uppercase text-indigo-700">
                  {p.provider} · {p.sourceRef}
                </span>
                <Badge tone="info">score {p.score}</Badge>
              </div>
              <p className="mt-1 font-medium text-slate-900">{p.title}</p>
              <p className="mt-1 text-slate-700">{p.content}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
