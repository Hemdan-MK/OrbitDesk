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
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Threads</h2>
        <Button variant="secondary" size="sm" onClick={onNewChat}>
          <Plus className="h-3.5 w-3.5" />
          New Chat
        </Button>
      </div>
      {conversations.length === 0 ? (
        <p className="text-xs text-slate-500">Ask a question to start a persisted thread.</p>
      ) : (
        <ul className="space-y-1.5">
          {conversations.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onSelect(c.id)}
                className={`w-full truncate rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition ${
                  activeId === c.id
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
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
