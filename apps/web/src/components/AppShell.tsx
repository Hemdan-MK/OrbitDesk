import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bot,
  Building2,
  CheckCircle2,
  Command,
  CreditCard,
  Database,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Moon,
  Plug,
  ScrollText,
  Sparkles,
  Sun,
  User,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { fetchOrganizations, switchOrganization } from '../lib/api';
import { CommandPalette } from './CommandPalette';

const NAV_GROUPS = [
  {
    group: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/assistant', label: 'AI Assistant', icon: Bot },
      { to: '/workflows', label: 'Workflows', icon: GitBranch },
      { to: '/approvals', label: 'Approval Center', icon: CheckCircle2 },
      { to: '/reports', label: 'Evidence Reports', icon: FileText },
    ],
  },
  {
    group: 'Knowledge & Tools',
    items: [
      { to: '/integrations', label: 'Connected Apps', icon: Plug },
      { to: '/knowledge', label: 'Knowledge & Sync', icon: Database },
    ],
  },
  {
    group: 'Governance',
    items: [
      { to: '/settings/team', label: 'Team & Roles', icon: Users },
      { to: '/settings/organization', label: 'Org Settings', icon: Building2 },
      { to: '/settings/profile', label: 'Profile', icon: User },
      { to: '/billing', label: 'Usage & Billing', icon: CreditCard },
      { to: '/audit', label: 'Audit Logs', icon: ScrollText },
      { to: '/onboarding', label: 'Onboarding', icon: Activity },
    ],
  },
];

export function AppShell() {
  const { apiBaseUrl, session, setSession, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();
  const [paletteOpen, setPaletteOpen] = useState(false);

  const orgQuery = useQuery({
    queryKey: ['organizations', session?.user.id],
    queryFn: () => fetchOrganizations(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function handleSwitchOrg(orgId: string) {
    if (!session) return;
    const res = await switchOrganization(apiBaseUrl, session.token, orgId);
    setSession({ ...session, activeOrganization: res.activeOrganization });
    await queryClient.invalidateQueries();
  }

  return (
    <div className="orbit-backdrop min-h-screen md:flex">
      <aside className="orbit-surface w-full border-b md:w-64 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 text-white shadow-md shadow-indigo-500/30">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-cyan-400">OrbitDesk</p>
            <p className="text-sm font-semibold orbit-text-primary">Command Plane</p>
          </div>
        </div>

        <nav className="space-y-5 p-3" aria-label="Main Navigation">
          {NAV_GROUPS.map((section) => (
            <div key={section.group}>
              <p className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-widest orbit-text-muted">
                {section.group}
              </p>
              <div className="flex flex-wrap gap-1 md:flex-col">
                {section.items.map(({ to, label, icon: Icon, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                        isActive
                          ? 'bg-gradient-to-r from-indigo-500/20 to-cyan-500/10 orbit-text-primary ring-1 ring-indigo-400/35'
                          : 'orbit-text-secondary hover:bg-indigo-500/10 hover:text-[var(--text-primary)]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`h-4 w-4 shrink-0 ${isActive ? 'text-cyan-400' : 'orbit-text-muted group-hover:text-cyan-400'}`}
                        />
                        <span>{label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="orbit-surface sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="orbit-subsurface inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium orbit-text-secondary transition hover:border-cyan-400/45 hover:text-[var(--text-primary)]"
            >
              <Command className="h-3.5 w-3.5 text-cyan-400" />
              <span>Quick Command…</span>
              <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px]">
                Ctrl K
              </kbd>
            </button>
            <p className="hidden text-xs orbit-text-muted lg:block">
              Ask once. Understand everything. Execute approved actions.
            </p>
          </div>

          {session && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
                className="orbit-subsurface inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium orbit-text-secondary transition hover:border-indigo-400/45"
              >
                {theme === 'dark' ? (
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-indigo-500" />
                )}
                <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>

              <label className="sr-only" htmlFor="org-switcher">
                Active Organization
              </label>
              <select
                id="org-switcher"
                value={session.activeOrganization.id}
                onChange={(e) => void handleSwitchOrg(e.target.value)}
                className="rounded-xl px-2.5 py-1.5 text-sm font-medium"
              >
                {(orgQuery.data?.organizations ?? [session.activeOrganization]).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.role})
                  </option>
                ))}
              </select>

              <span className="hidden font-mono text-xs orbit-text-secondary sm:inline">
                {session.user.email}
              </span>

              <button
                type="button"
                onClick={() => void signOut()}
                className="orbit-subsurface inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium orbit-text-primary transition hover:border-red-400/45 hover:text-red-400"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-6">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
