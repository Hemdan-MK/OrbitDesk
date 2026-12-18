import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { IntegrationProvider } from '@orbitdesk/contracts';
import { EvidenceReportCard } from '../components/EvidenceReportCard';
import { ConversationSidebar } from '../components/assistant/ConversationSidebar';
import { AlertBanner, Badge, Button, Card, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  createConversation,
  fetchConversationDetail,
  fetchConversations,
  fetchDashboardOverview,
  sendConversationMessage,
  type AssistantReply,
} from '../lib/api';

const PROVIDERS: Array<{ id: IntegrationProvider; label: string }> = [
  { id: 'jira', label: 'Jira' },
  { id: 'slack', label: 'Slack' },
  { id: 'google_drive', label: 'Google Drive' },
  { id: 'github', label: 'GitHub' },
];

const STARTER_PROMPTS = [
  'Why are payment webhook timeouts happening?',
  'Summarize recent Jira issues and GitHub pull requests',
  'What operational runbooks exist in Google Drive?',
];

export function AssistantPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState('');
  const [selectedProviders, setSelectedProviders] = useState<IntegrationProvider[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [repliesByConv, setRepliesByConv] = useState<Record<string, AssistantReply[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const conversationsQuery = useQuery({
    queryKey: ['conversations', session?.activeOrganization.id],
    queryFn: () => fetchConversations(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', session?.activeOrganization.id],
    queryFn: () => fetchDashboardOverview(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const threadDetailQuery = useQuery({
    queryKey: ['conversation-detail', activeConvId],
    queryFn: () => fetchConversationDetail(apiBaseUrl, session!.token, activeConvId!),
    enabled: Boolean(session && activeConvId),
  });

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
    const trimmed = question.trim();
    try {
      let convId = activeConvId;
      if (!convId) {
        const created = await createConversation(apiBaseUrl, session.token, trimmed.slice(0, 60));
        convId = created.conversation.id;
        setActiveConvId(convId);
      }

      const reply = await sendConversationMessage(
        apiBaseUrl,
        session.token,
        convId,
        trimmed,
        selectedProviders.length > 0 ? selectedProviders : undefined,
      );

      setRepliesByConv((prev) => ({
        ...prev,
        [convId!]: [reply, ...(prev[convId!] ?? [])],
      }));
      setQuestion('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['conversations'] }),
        queryClient.invalidateQueries({ queryKey: ['conversation-detail', convId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] }),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed');
    } finally {
      setBusy(false);
    }
  }

  const aiBackend = overviewQuery.data?.aiMetrics.aiProvider;
  const ragBackend = overviewQuery.data?.aiMetrics.embeddingProvider;
  const currentReplies = activeConvId ? (repliesByConv[activeConvId] ?? []) : [];
  const persistedMessages = threadDetailQuery.data?.messages ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Workflow Assistant"
        description="Evidence-backed Q&A across authorized Jira, Slack, Google Drive, and GitHub context."
        actions={
          aiBackend && (
            <Badge tone={aiBackend === 'local_deterministic' ? 'warning' : 'success'}>
              LLM: {aiBackend} · RAG: {ragBackend ?? aiBackend}
            </Badge>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-4">
        <ConversationSidebar
          conversations={conversationsQuery.data?.conversations ?? []}
          activeId={activeConvId}
          onSelect={(id) => {
            setActiveConvId(id);
            setError(null);
          }}
          onNewChat={() => {
            setActiveConvId(null);
            setError(null);
          }}
        />

        <div className="space-y-4 lg:col-span-3">
          <Card>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
                <Button type="submit" disabled={busy}>
                  {busy ? 'Analyzing…' : 'Ask OrbitDesk'}
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {STARTER_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setQuestion(sample)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
                  >
                    {sample}
                  </button>
                ))}
              </div>

              {error && <AlertBanner tone="error">{error}</AlertBanner>}
            </form>
          </Card>

          <div className="space-y-4">
            {currentReplies.map((r) => (
              <Card key={r.id} as="article" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">
                    Model: {r.model} {r.latencyMs !== undefined ? `· ${r.latencyMs} ms` : ''}
                  </span>
                  {r.abstained && <Badge tone="warning">Abstained: insufficient evidence</Badge>}
                </div>

                <EvidenceReportCard
                  answer={r.content}
                  verifiedFacts={r.verifiedFacts}
                  inferences={r.inferences}
                  recommendations={r.recommendations}
                  unknowns={r.unknowns}
                  citations={r.citations}
                />
              </Card>
            ))}

            {currentReplies.length === 0 &&
              persistedMessages
                .filter((m) => m.role === 'assistant')
                .map((m) => (
                  <Card key={m.id} as="article" className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500">
                        Model: {m.model ?? 'orbitdesk'} · {m.createdAt}
                      </span>
                      {m.abstained && (
                        <Badge tone="warning">Abstained: insufficient evidence</Badge>
                      )}
                    </div>
                    <EvidenceReportCard answer={m.content} citations={m.citations} />
                  </Card>
                ))}
          </div>
        </div>
      </div>
    </div>
  );
}
