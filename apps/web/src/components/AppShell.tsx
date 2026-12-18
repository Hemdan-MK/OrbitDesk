import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bot,
  Building2,
  CheckCircle2,
  CreditCard,
  Database,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Plug,
  ScrollText,
  User,
  Users,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchOrganizations, switchOrganization } from '../lib/api';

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
  const queryClient = useQueryClient();

  const orgQuery = useQuery({
    queryKey: ['organizations', session?.user.id],
    queryFn: () => fetchOrganizations(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  async function handleSwitchOrg(orgId: string) {
    if (!session) return;
    const res = await switchOrganization(apiBaseUrl, session.token, orgId);
    setSession({ ...session, activeOrganization: res.activeOrganization });
    await queryClient.invalidateQueries();
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 md:flex">
      <aside className="w-full border-b border-slate-200 bg-white md:w-64 md:shrink-0 md:border-b-0 md:border-r">
        <div className="border-b border-slate-200 px-4 py-4">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">OrbitDesk</p>
          <p className="mt-0.5 text-sm font-semibold text-slate-900">Workflow Intelligence</p>
        </div>
        <nav className="space-y-4 p-3" aria-label="Main Navigation">
          {NAV_GROUPS.map((section) => (
            <div key={section.group}>
              <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {section.group}
              </p>
              <div className="flex flex-wrap gap-1 md:flex-col">
                {section.items.map(({ to, label, icon: Icon, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3">
          <p className="text-xs text-slate-500">
            Ask once. Understand everything. Execute approved actions across your business tools.
          </p>
          {session && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="sr-only" htmlFor="org-switcher">
                Active Organization
              </label>
              <select
                id="org-switcher"
                value={session.activeOrganization.id}
                onChange={(e) => void handleSwitchOrg(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-800"
              >
                {(orgQuery.data?.organizations ?? [session.activeOrganization]).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.role})
                  </option>
                ))}
              </select>
              <span className="text-xs text-slate-600">{session.user.email}</span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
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
    </div>
  );
}
