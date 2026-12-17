import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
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
      <div>
        <h1 className="text-xl font-bold text-slate-900">Knowledge &amp; Synchronization Status</h1>
        <p className="text-sm text-slate-600">
          Hybrid pgvector + lexical index scoped strictly to your organization and source ACLs.
        </p>
      </div>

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

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold">Permission-Aware Knowledge Search</h2>
        <form onSubmit={(e) => void handleSearch(e)} className="flex flex-wrap gap-2">
          <input
            type="text"
            required
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search indexed issues, Slack messages, Drive docs, and PRs…"
            className="min-w-[260px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={searching}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            {searching ? 'Searching…' : 'Search'}
          </button>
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
                <span>score {p.score}</span>
              </div>
              <p className="mt-1 font-medium text-slate-900">{p.title}</p>
              <p className="mt-1 text-slate-700">{p.content}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
