import { Plus } from 'lucide-react';
import type { ConversationSummary } from '../../lib/api';
import { Button, Card } from '../ui';

export function ConversationSidebar({
  conversations,
  activeId,
  onSelect,
  onNewChat,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
}) {
  return (
    <Card as="aside" className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[11px] font-bold uppercase tracking-wider orbit-text-muted">Threads</h2>
        <Button variant="secondary" size="sm" onClick={onNewChat}>
          <Plus className="h-3.5 w-3.5" />
          New Chat
        </Button>
      </div>
      {conversations.length === 0 ? (
        <p className="text-xs orbit-text-muted">Ask a question to start a persisted thread.</p>
      ) : (
        <ul className="space-y-1.5">
          {conversations.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onSelect(c.id)}
                className={`w-full truncate rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                  activeId === c.id
                    ? 'border-cyan-400/50 bg-indigo-500/15 orbit-text-primary'
                    : 'orbit-subsurface orbit-text-secondary hover:border-indigo-400/40'
                }`}
              >
                {c.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
