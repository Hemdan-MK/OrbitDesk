import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  Bot,
  Check,
  Copy,
  FileSearch,
  GitPullRequest,
  Layers,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { IntegrationProvider } from '@orbitdesk/contracts';
import { EvidenceReportCard } from '../components/EvidenceReportCard';
import { ConversationSidebar } from '../components/assistant/ConversationSidebar';
import { AlertBanner, Badge, Button } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  createConversation,
  fetchConversationDetail,
  fetchConversations,
  fetchDashboardOverview,
  saveEvidenceReport,
  sendConversationMessage,
  type AssistantReply,
} from '../lib/api';

const PROVIDERS: Array<{ id: IntegrationProvider; label: string; dotClass: string }> = [
  { id: 'jira', label: 'Jira', dotClass: 'bg-blue-500' },
  { id: 'slack', label: 'Slack', dotClass: 'bg-violet-500' },
  { id: 'google_drive', label: 'Google Drive', dotClass: 'bg-emerald-500' },
  { id: 'github', label: 'GitHub', dotClass: 'bg-slate-600' },
];

const STARTER_CARDS: Array<{
  title: string;
  prompt: string;
  sources: string;
  icon: typeof Sparkles;
}> = [
  {
    title: 'Jira Issue Synthesis',
    prompt: 'Summarize open Jira issues in KAN and recommend next tasks',
    sources: 'Jira + Drive',
    icon: Layers,
  },
  {
    title: 'Incident Root-Cause Brief',
    prompt: 'Why are payment webhook timeouts happening?',
    sources: 'Jira + Slack + Drive',
    icon: FileSearch,
  },
  {
    title: 'Engineering PR Review',
    prompt: 'Which recent GitHub pull requests relate to reliability or retry handling?',
    sources: 'GitHub + Jira',
    icon: GitPullRequest,
  },
  {
    title: 'Runbook Verification',
    prompt: 'What operational runbooks exist in Google Drive?',
    sources: 'Google Drive',
    icon: ShieldCheck,
  },
];

interface StudioTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt?: string;
  reply?: AssistantReply;
  abstained?: boolean;
  model?: string | null;
  citations?: AssistantReply['citations'];
}

export function AssistantPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const [question, setQuestion] = useState('');
  const [pendingUserPrompt, setPendingUserPrompt] = useState<string | null>(null);
  const [selectedProviders, setSelectedProviders] = useState<IntegrationProvider[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [sessionTurnsByConv, setSessionTurnsByConv] = useState<Record<string, StudioTurn[]>>({});
  const [richReplyById, setRichReplyById] = useState<Record<string, AssistantReply>>({});
  const [savedReplyIds, setSavedReplyIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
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
    retry: false,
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

  async function submitQuestion() {
    if (!session || !question.trim() || busy) return;
    const trimmed = question.trim();
    setBusy(true);
    setError(null);
    setPendingUserPrompt(trimmed);
    setQuestion('');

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

      setRichReplyById((prev) => ({ ...prev, [reply.id]: reply }));
      setSessionTurnsByConv((prev) => {
        const existing = prev[convId!] ?? [];
        return {
          ...prev,
          [convId!]: [
            ...existing,
            {
              id: `user-${reply.id}`,
              role: 'user',
              content: trimmed,
            },
            {
              id: reply.id,
              role: 'assistant',
              content: reply.content,
              reply,
              abstained: reply.abstained,
              model: reply.model,
              citations: reply.citations,
            },
          ],
        };
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['conversations'] }),
        queryClient.invalidateQueries({ queryKey: ['conversation-detail', convId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] }),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed');
      setQuestion(trimmed);
    } finally {
      setPendingUserPrompt(null);
      setBusy(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void submitQuestion();
  }

  function handleTextareaKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitQuestion();
    }
  }

  async function handleSaveReport(reply: AssistantReply) {
    if (!session) return;
    setError(null);
    try {
      await saveEvidenceReport(apiBaseUrl, session.token, {
        title: reply.content.slice(0, 80),
        sourceType: 'assistant',
        sourceId: activeConvId ?? undefined,
        model: reply.model,
        summary: {
          answer: reply.content,
          verifiedFacts: reply.verifiedFacts,
          inferences: reply.inferences,
          recommendations: reply.recommendations,
          unknowns: reply.unknowns,
          citations: reply.citations,
        },
      });
      setSavedReplyIds((prev) => ({ ...prev, [reply.id]: true }));
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed saving report');
    }
  }

  async function handleCopyText(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // Ignore clipboard permission errors in headless runs.
    }
  }

  const aiBackend = overviewQuery.data?.aiMetrics.aiProvider;
  const ragBackend = overviewQuery.data?.aiMetrics.embeddingProvider;
  const conversations = conversationsQuery.data?.conversations ?? [];
  const activeConversation = conversations.find((c) => c.id === activeConvId) ?? null;

  const timelineTurns: StudioTurn[] = useMemo(() => {
    const persisted = threadDetailQuery.data?.messages ?? [];
    if (persisted.length > 0) {
      const seenIds = new Set(persisted.map((m) => m.id));
      const base: StudioTurn[] = persisted.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt,
        reply: richReplyById[m.id],
        abstained: m.abstained,
        model: m.model,
        citations: m.citations,
      }));
      const extra = (activeConvId ? (sessionTurnsByConv[activeConvId] ?? []) : []).filter(
        (t) => t.role === 'assistant' && !seenIds.has(t.id),
      );
      return [...base, ...extra];
    }
    return activeConvId ? (sessionTurnsByConv[activeConvId] ?? []) : [];
  }, [activeConvId, richReplyById, sessionTurnsByConv, threadDetailQuery.data?.messages]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [timelineTurns.length, pendingUserPrompt, busy]);

  return (
    <div className="flex flex-col gap-4 lg:grid lg:h-[calc(100vh-7.25rem)] lg:min-h-[620px] lg:grid-cols-[270px_minmax(0,1fr)]">
      <ConversationSidebar
        conversations={conversations}
        activeId={activeConvId}
        aiBackend={aiBackend}
        ragBackend={ragBackend}
        onSelect={(id) => {
          setActiveConvId(id);
          setError(null);
        }}
        onNewChat={() => {
          setActiveConvId(null);
          setError(null);
        }}
      />

      <section className="orbit-surface flex min-h-[580px] flex-col overflow-hidden rounded-[24px] lg:h-full">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight orbit-text-primary">
                AI Workflow Assistant
              </h1>
              {activeConversation && <Badge tone="neutral">{activeConversation.title}</Badge>}
            </div>
            <p className="mt-0.5 text-xs orbit-text-secondary">
              Permission-aware evidence retrieval across Jira, Slack, Google Drive, and GitHub.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {aiBackend && (
              <Badge tone={aiBackend === 'local_deterministic' ? 'warning' : 'success'}>
                LLM: {aiBackend} · RAG: {ragBackend ?? aiBackend}
              </Badge>
            )}
            <Link
              to="/reports"
              className="orbit-subsurface rounded-xl px-3 py-1.5 text-xs font-semibold orbit-text-primary transition hover:border-[var(--accent-primary)]"
            >
              Saved Reports
            </Link>
          </div>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {timelineTurns.length === 0 && !pendingUserPrompt && (
            <div className="mx-auto flex max-w-3xl flex-col items-center justify-center py-6 text-center">
              <div className="orbit-accent-bg flex h-12 w-12 items-center justify-center rounded-2xl">
                <Bot className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-xl font-bold tracking-tight orbit-text-primary">
                Ask once across your connected stack
              </h2>
              <p className="mt-1.5 max-w-xl text-sm orbit-text-secondary">
                Every answer separates verified facts, inferences, recommendations, and unknowns
                with clickable source citations — and automatically abstains when evidence is
                missing.
              </p>

              <div className="mt-6 grid w-full gap-3 text-left sm:grid-cols-2">
                {STARTER_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      onClick={() => setQuestion(card.prompt)}
                      className="orbit-subsurface orbit-card-hover flex flex-col justify-between gap-2 rounded-2xl p-4 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="orbit-accent-soft flex h-7 w-7 items-center justify-center rounded-lg">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="text-[10px] font-semibold uppercase tracking-wider orbit-text-muted">
                          {card.sources}
                        </span>
                      </div>
                      <div>
                        <p className="text-xs font-bold orbit-text-primary">{card.title}</p>
                        <p className="mt-0.5 text-xs orbit-text-secondary">{card.prompt}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {timelineTurns.map((turn) => {
            if (turn.role === 'user') {
              return (
                <div key={turn.id} className="flex justify-end">
                  <div className="orbit-accent-bg max-w-2xl rounded-2xl rounded-br-md px-4 py-2.5 text-sm shadow-xs">
                    <p className="whitespace-pre-line">{turn.content}</p>
                  </div>
                </div>
              );
            }

            const rich = turn.reply;
            return (
              <div key={turn.id} className="flex items-start gap-3">
                <div className="orbit-accent-soft mt-1 hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] sm:flex">
                  <Bot className="h-4 w-4" />
                </div>
                <article className="orbit-subsurface min-w-0 flex-1 space-y-3 rounded-2xl rounded-tl-md p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold orbit-text-primary">OrbitDesk</span>
                      <span className="font-mono text-[11px] orbit-text-muted">
                        {turn.model ?? 'orbitdesk'}
                        {rich?.latencyMs !== undefined ? ` · ${rich.latencyMs} ms` : ''}
                      </span>
                      {turn.abstained && (
                        <Badge tone="warning">Abstained: insufficient evidence</Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleCopyText(turn.id, turn.content)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copiedId === turn.id ? 'Copied' : 'Copy'}
                      </Button>

                      {rich &&
                        (savedReplyIds[rich.id] ? (
                          <Link
                            to="/reports"
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-500"
                          >
                            <Check className="h-3.5 w-3.5" /> Saved to Reports
                          </Link>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleSaveReport(rich)}
                          >
                            <Bookmark className="h-3.5 w-3.5" />
                            Save to Reports
                          </Button>
                        ))}
                    </div>
                  </div>

                  <EvidenceReportCard
                    answer={turn.content}
                    verifiedFacts={rich?.verifiedFacts}
                    inferences={rich?.inferences}
                    recommendations={rich?.recommendations}
                    unknowns={rich?.unknowns}
                    citations={rich?.citations ?? turn.citations}
                  />
                </article>
              </div>
            );
          })}

          {pendingUserPrompt && (
            <>
              <div className="flex justify-end">
                <div className="orbit-accent-bg max-w-2xl rounded-2xl rounded-br-md px-4 py-2.5 text-sm shadow-xs">
                  <p className="whitespace-pre-line">{pendingUserPrompt}</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="orbit-accent-soft flex h-8 w-8 shrink-0 animate-pulse items-center justify-center rounded-xl border border-[var(--border-subtle)]">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="orbit-subsurface flex-1 rounded-2xl rounded-tl-md p-4">
                  <p className="text-xs font-semibold orbit-text-primary">
                    Retrieving authorized context &amp; synthesizing cited evidence…
                  </p>
                  <p className="mt-1 text-xs orbit-text-muted">
                    Checking source permissions across{' '}
                    {selectedProviders.length > 0
                      ? selectedProviders.join(', ')
                      : 'all connected integrations'}
                    .
                  </p>
                </div>
              </div>
            </>
          )}

          <div ref={feedEndRef} />
        </div>

        <form
          onSubmit={handleFormSubmit}
          className="space-y-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-3.5 backdrop-blur-md"
        >
          {error && <AlertBanner tone="error">{error}</AlertBanner>}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
              Sources:
            </span>
            <button
              type="button"
              onClick={() => setSelectedProviders([])}
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                selectedProviders.length === 0
                  ? 'orbit-accent-soft border-[var(--border-strong)]'
                  : 'orbit-subsurface orbit-text-secondary hover:text-[var(--text-primary)]'
              }`}
            >
              All Sources
            </button>
            {PROVIDERS.map((p) => {
              const checked = selectedProviders.includes(p.id);
              return (
                <label
                  key={p.id}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                    checked
                      ? 'orbit-accent-soft border-[var(--accent-primary)]'
                      : 'orbit-subsurface orbit-text-secondary hover:text-[var(--text-primary)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={checked}
                    onChange={() => toggleProvider(p.id)}
                  />
                  <span className={`h-2 w-2 rounded-full ${p.dotClass}`} />
                  {p.label}
                </label>
              );
            })}
          </div>

          <div className="flex items-end gap-2.5">
            <textarea
              rows={2}
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Find unresolved high-priority payment issues from Jira and check Slack/Drive context…"
              className="min-h-[52px] flex-1 resize-none rounded-2xl px-3.5 py-2.5 text-sm"
            />
            <Button type="submit" disabled={busy}>
              <Send className="h-3.5 w-3.5" />
              {busy ? 'Analyzing…' : 'Ask OrbitDesk'}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
