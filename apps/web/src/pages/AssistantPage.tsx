import { useState, type FormEvent } from 'react';
import type { IntegrationProvider } from '@orbitdesk/contracts';
import { useAuth } from '../context/AuthContext';
import { askAssistant, type AssistantReply } from '../lib/api';

const PROVIDERS: Array<{ id: IntegrationProvider; label: string }> = [
  { id: 'jira', label: 'Jira' },
  { id: 'slack', label: 'Slack' },
  { id: 'google_drive', label: 'Google Drive' },
  { id: 'github', label: 'GitHub' },
];

export function AssistantPage() {
  const { apiBaseUrl, session } = useAuth();
  const [question, setQuestion] = useState('');
  const [selectedProviders, setSelectedProviders] = useState<IntegrationProvider[]>([]);
  const [replies, setReplies] = useState<AssistantReply[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleProvider(provider: IntegrationProvider) {
    setSelectedProviders((prev) =>
      prev.includes(provider) ? prev.filter((p) => p !== provider) : [...prev, provider],
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!session || !question.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const reply = await askAssistant(
        apiBaseUrl,
        session.token,
        question.trim(),
        selectedProviders.length > 0 ? selectedProviders : undefined,
      );
      setReplies((prev) => [reply, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">AI Workflow Assistant</h1>
        <p className="text-sm text-slate-600">
          Evidence-backed Q&amp;A across authorized Jira, Slack, Google Drive, and GitHub context.
        </p>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <div className="flex flex-wrap gap-3">
          {PROVIDERS.map((p) => (
            <label
              key={p.id}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700"
            >
              <input
                type="checkbox"
                checked={selectedProviders.includes(p.id)}
                onChange={() => toggleProvider(p.id)}
              />
              {p.label}
            </label>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            required
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Find unresolved high-priority payment issues from Jira and check Slack/Drive context…"
            className="min-w-[260px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {busy ? 'Analyzing…' : 'Ask OrbitDesk'}
          </button>
        </div>

        {error && (
          <div
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
            role="alert"
          >
            {error}
          </div>
        )}
      </form>

      <div className="space-y-4">
        {replies.map((r) => (
          <article
            key={r.id}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">
                Model: {r.model} {r.latencyMs !== undefined ? `· ${r.latencyMs} ms` : ''}
              </span>
              {r.abstained && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  Abstained: insufficient evidence
                </span>
              )}
            </div>

            <p className="whitespace-pre-line text-sm text-slate-800">{r.content}</p>

            {r.verifiedFacts.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase text-emerald-700">Verified Facts</h3>
                <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                  {r.verifiedFacts.map((f, idx) => (
                    <li key={idx}>
                      {f.statement}{' '}
                      <span className="font-mono text-xs">[{f.sourceRefs.join(', ')}]</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {r.inferences.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase text-indigo-700">Inferences</h3>
                <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                  {r.inferences.map((inf, idx) => (
                    <li key={idx}>{inf}</li>
                  ))}
                </ul>
              </div>
            )}

            {r.recommendations.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase text-slate-700">Recommendations</h3>
                <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                  {r.recommendations.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}

            {r.unknowns.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase text-amber-700">Unknowns / Gaps</h3>
                <ul className="mt-1 list-disc pl-5 text-sm text-slate-600">
                  {r.unknowns.map((u, idx) => (
                    <li key={idx}>{u}</li>
                  ))}
                </ul>
              </div>
            )}

            {r.citations.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <h3 className="text-xs font-semibold uppercase text-slate-500">Source Citations</h3>
                <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                  {r.citations.map((cit) => (
                    <li key={cit.sourceRef}>
                      <span className="font-semibold text-slate-800">
                        [{cit.provider}] {cit.sourceRef}
                      </span>
                      : {cit.excerpt}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
