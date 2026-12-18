import {
  Bot,
  CheckCircle2,
  Command,
  CreditCard,
  Database,
  FileText,
  GitBranch,
  LayoutDashboard,
  Palette,
  Plug,
  ScrollText,
  Settings,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { THEME_OPTIONS, useTheme } from '../context/ThemeContext';

interface CommandItem {
  id: string;
  label: string;
  hint: string;
  group: string;
  icon: typeof LayoutDashboard;
  run: () => void;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { setTheme } = useTheme();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) {
      setQuery('');
    }
  }, [open]);

  const commands: CommandItem[] = useMemo(
    () => [
      {
        id: 'nav-dashboard',
        label: 'Operations Dashboard',
        hint: '/',
        group: 'Workspace',
        icon: LayoutDashboard,
        run: () => navigate('/'),
      },
      {
        id: 'nav-assistant',
        label: 'AI Workflow Assistant',
        hint: '/assistant',
        group: 'Workspace',
        icon: Bot,
        run: () => navigate('/assistant'),
      },
      {
        id: 'nav-workflows',
        label: 'Workflows & Runs',
        hint: '/workflows',
        group: 'Workspace',
        icon: GitBranch,
        run: () => navigate('/workflows'),
      },
      {
        id: 'nav-reports',
        label: 'Evidence-Backed Reports',
        hint: '/reports',
        group: 'Workspace',
        icon: FileText,
        run: () => navigate('/reports'),
      },
      {
        id: 'nav-approvals',
        label: 'Approval Center',
        hint: '/approvals',
        group: 'Workspace',
        icon: CheckCircle2,
        run: () => navigate('/approvals'),
      },
      {
        id: 'nav-integrations',
        label: 'Connected Applications',
        hint: '/integrations',
        group: 'Data & API',
        icon: Plug,
        run: () => navigate('/integrations'),
      },
      {
        id: 'nav-knowledge',
        label: 'Knowledge, Vector Search & GraphQL Explorer',
        hint: '/knowledge',
        group: 'Data & API',
        icon: Database,
        run: () => navigate('/knowledge'),
      },
      {
        id: 'nav-team',
        label: 'Team & Permissions Management',
        hint: '/settings/team',
        group: 'Organization',
        icon: Users,
        run: () => navigate('/settings/team'),
      },
      {
        id: 'nav-billing',
        label: 'Usage & Subscription Dashboard',
        hint: '/billing',
        group: 'Organization',
        icon: CreditCard,
        run: () => navigate('/billing'),
      },
      {
        id: 'nav-audit',
        label: 'Audit Logs',
        hint: '/audit',
        group: 'Organization',
        icon: ScrollText,
        run: () => navigate('/audit'),
      },
      {
        id: 'nav-settings',
        label: 'Workspace Settings (Organization, Profile, Onboarding)',
        hint: '/settings',
        group: 'Organization',
        icon: Settings,
        run: () => navigate('/settings'),
      },
      ...THEME_OPTIONS.map((t) => ({
        id: `theme-${t.id}`,
        label: `Switch Theme: ${t.label}`,
        hint: 'Appearance',
        group: 'Appearance',
        icon: Palette,
        run: () => setTheme(t.id),
      })),
    ],
    [navigate, setTheme],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.hint.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q),
    );
  }, [commands, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 px-4 pt-20 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={onClose}
    >
      <div
        className="orbit-surface w-full max-w-xl overflow-hidden rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Command className="orbit-accent h-4 w-4" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'Enter' && filtered[0]) {
                filtered[0].run();
                onClose();
              }
            }}
            placeholder="Jump to a screen, GraphQL Explorer, or theme…"
            className="w-full !border-0 !bg-transparent text-sm !shadow-none focus:!outline-none"
          />
          <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px] orbit-text-muted">
            ESC
          </kbd>
        </div>

        <ul className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs orbit-text-muted">
              No matching commands.
            </li>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      item.run();
                      onClose();
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition hover:bg-[var(--accent-soft)]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="orbit-accent h-4 w-4" />
                      <span className="font-medium orbit-text-primary">{item.label}</span>
                    </span>
                    <span className="font-mono text-[11px] orbit-text-muted">{item.hint}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
