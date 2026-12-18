import { Cpu, MessageSquare, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ConversationSummary } from '../../lib/api';
import { Button } from '../ui';

function formatShortDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function ConversationSidebar({
  conversations,
  activeId,
  onSelect,
  onNewChat,
  aiBackend,
  ragBackend,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  aiBackend?: string;
  ragBackend?: string;
}) {
  const [filter, setFilter] = useState('');

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, filter]);

  return (
    <aside className="orbit-surface flex flex-col overflow-hidden rounded-[22px] lg:h-full">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3.5">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider orbit-text-muted">Threads</h2>
          <p className="text-[11px] orbit-text-secondary">
            {conversations.length} persisted conversation{conversations.length === 1 ? '' : 's'}
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={onNewChat}>
          <Plus className="h-3.5 w-3.5" />
          New Chat
        </Button>
      </div>

      <div className="border-b border-[var(--border-subtle)] px-3 py-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 orbit-text-muted" />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter threads…"
            aria-label="Filter conversation threads"
            className="w-full rounded-xl py-1.5 pl-8 pr-2.5 text-xs"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5">
        {visible.length === 0 ? (
          <div className="orbit-subsurface rounded-2xl p-3.5 text-xs orbit-text-muted">
            {conversations.length === 0
              ? 'Ask a cross-platform question to start your first grounded investigation.'
              : 'No matching threads.'}
          </div>
        ) : (
          <ul className="space-y-1.5">
            {visible.map((c) => {
              const selected = activeId === c.id;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    className={`group flex w-full items-start gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition ${
                      selected
                        ? 'orbit-accent-soft border-[var(--border-strong)] shadow-xs'
                        : 'orbit-subsurface border-transparent hover:border-[var(--accent-primary)]'
                    }`}
                  >
                    <MessageSquare
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        selected ? 'orbit-accent' : 'orbit-text-muted'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-xs font-semibold ${
                          selected ? 'orbit-text-primary' : 'orbit-text-secondary'
                        }`}
                      >
                        {c.title}
                      </p>
                      <p className="mt-0.5 text-[10px] orbit-text-muted">
                        {formatShortDate(c.updatedAt)}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {aiBackend && (
        <div className="border-t border-[var(--border-subtle)] px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] orbit-text-secondary">
            <Cpu className="h-3.5 w-3.5 shrink-0 orbit-accent" />
            <span className="truncate font-mono">
              {aiBackend} · {ragBackend ?? aiBackend}
            </span>
          </div>
        </div>
      )}
    </aside>
  );
}
