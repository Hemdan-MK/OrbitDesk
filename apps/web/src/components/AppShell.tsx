import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  CheckCircle2,
  Command,
  CreditCard,
  Database,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ScrollText,
  Settings,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { THEME_OPTIONS, useTheme } from '../context/ThemeContext';
import { fetchDashboardOverview, fetchOrganizations, switchOrganization } from '../lib/api';
import { CommandPalette } from './CommandPalette';

const SIDEBAR_STORAGE_KEY = 'orbitdesk_sidebar_collapsed_v1';

const NAV_GROUPS = [
  {
    group: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/assistant', label: 'AI Assistant', icon: Bot },
      { to: '/workflows', label: 'Workflows & Reports', icon: GitBranch },
      { to: '/approvals', label: 'Approval Center', icon: CheckCircle2, badgeKey: 'approvals' },
    ],
  },
  {
    group: 'Data & API',
    items: [
      { to: '/integrations', label: 'Connected Apps', icon: Plug },
      { to: '/knowledge', label: 'Knowledge & Sync', icon: Database },
    ],
  },
  {
    group: 'Organization',
    items: [
      { to: '/settings/team', label: 'Team & Roles', icon: Users },
      { to: '/billing', label: 'Usage & Billing', icon: CreditCard },
      { to: '/audit', label: 'Audit Logs', icon: ScrollText },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

function loadSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function AppShell() {
  const { apiBaseUrl, session, setSession, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => loadSidebarCollapsed());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const orgQuery = useQuery({
    queryKey: ['organizations', session?.user.id],
    queryFn: () => fetchOrganizations(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', session?.activeOrganization.id],
    queryFn: () => fetchDashboardOverview(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const pendingApprovals = overviewQuery.data?.pendingApprovals ?? 0;

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // Ignore storage errors.
    }
  }, [collapsed]);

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
      <aside
        className={`orbit-surface flex flex-col justify-between border-b transition-all duration-200 md:sticky md:top-0 md:h-screen md:shrink-0 md:border-b-0 md:border-r ${
          collapsed ? 'md:w-[74px]' : 'md:w-64'
        }`}
      >
        <div>
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-3.5">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="orbit-accent-bg flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-bold shadow-xs">
                O
              </div>
              {!collapsed && (
                <div className="truncate">
                  <p className="text-sm font-bold tracking-tight orbit-text-primary">OrbitDesk</p>
                  <p className="text-[11px] orbit-text-muted">Operations Console</p>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-label="Toggle navigation menu"
                className="orbit-subsurface rounded-lg p-1.5 orbit-text-secondary md:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setCollapsed((prev) => !prev)}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="orbit-subsurface hidden rounded-lg p-1.5 orbit-text-secondary transition hover:text-[var(--text-primary)] md:inline-flex"
              >
                {collapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {session && (
            <div
              className={`border-b border-[var(--border-subtle)] px-3 py-2.5 ${
                collapsed ? 'md:hidden' : ''
              }`}
            >
              <label
                className="mb-1 block text-[10px] font-semibold uppercase tracking-wider orbit-text-muted"
                htmlFor="org-switcher"
              >
                Workspace
              </label>
              <select
                id="org-switcher"
                aria-label="Active Organization"
                value={session.activeOrganization.id}
                onChange={(e) => void handleSwitchOrg(e.target.value)}
                className="w-full rounded-xl px-2.5 py-1.5 text-xs font-semibold"
              >
                {(orgQuery.data?.organizations ?? [session.activeOrganization]).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.role})
                  </option>
                ))}
              </select>
            </div>
          )}

          <nav
            className={`${mobileMenuOpen ? 'block' : 'hidden'} space-y-4 overflow-y-auto p-2.5 md:block`}
            aria-label="Main Navigation"
          >
            {NAV_GROUPS.map((section) => (
              <div key={section.group}>
                {!collapsed && (
                  <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-wider orbit-text-muted">
                    {section.group}
                  </p>
                )}
                <div className="space-y-0.5">
                  {section.items.map(({ to, label, icon: Icon, end, badgeKey }) => (
                    <NavLink
                      key={to}
                      to={to}
                      end={end}
                      onClick={() => setMobileMenuOpen(false)}
                      title={collapsed ? label : undefined}
                      className={({ isActive }) =>
                        `group flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition ${
                          isActive
                            ? 'orbit-accent-soft font-semibold'
                            : 'orbit-text-secondary hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)]'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span className="flex items-center gap-2.5 overflow-hidden">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isActive
                                  ? 'orbit-accent'
                                  : 'orbit-text-muted group-hover:text-[var(--text-primary)]'
                              }`}
                            />
                            {!collapsed && <span className="truncate">{label}</span>}
                          </span>
                          {!collapsed && badgeKey === 'approvals' && pendingApprovals > 0 && (
                            <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-700">
                              {pendingApprovals}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
          </nav>
        </div>

        {session && (
          <div className="border-t border-[var(--border-subtle)] p-3">
            {!collapsed && (
              <p className="mb-2 truncate font-mono text-[11px] orbit-text-secondary">
                {session.user.email}
              </p>
            )}
            <button
              type="button"
              onClick={() => void signOut()}
              title="Sign out"
              className="orbit-subsurface flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold orbit-text-primary transition hover:border-red-400/50 hover:text-red-600"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              {!collapsed && <span>Sign out</span>}
            </button>
          </div>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="orbit-surface sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b px-6 py-2.5">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="orbit-subsurface inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium orbit-text-secondary transition hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
          >
            <Command className="orbit-accent h-3.5 w-3.5" />
            <span>Quick Command…</span>
            <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px]">
              Ctrl K
            </kbd>
          </button>

          <div
            className="orbit-subsurface inline-flex items-center rounded-xl p-0.5"
            role="group"
            aria-label="Design Theme"
          >
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTheme(opt.id)}
                aria-pressed={theme === opt.id}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  theme === opt.id
                    ? 'orbit-accent-bg shadow-xs'
                    : 'orbit-text-secondary hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-6">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
