import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { OrgRole } from '@orbitdesk/contracts';
import { useAuth } from '../context/AuthContext';
import {
  createInvitation,
  fetchInvitations,
  fetchMembers,
  revokeInvitation,
  suspendMember,
  updateMemberRole,
  updateOrganization,
  updateProfile,
} from '../lib/api';

export function OrgSettingsPage() {
  const { apiBaseUrl, session, setSession } = useAuth();
  const [name, setName] = useState(session?.activeOrganization.name ?? '');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setError(null);
    setSaved(null);
    try {
      const res = await updateOrganization(
        apiBaseUrl,
        session.token,
        session.activeOrganization.id,
        name,
      );
      setSession({
        ...session,
        activeOrganization: { ...session.activeOrganization, name: res.organization.name },
      });
      setSaved('Organization settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Organization Settings</h1>
      {error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </div>
      )}
      {saved && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {saved}
        </div>
      )}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Organization Name
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Save Organization
        </button>
      </form>
    </div>
  );
}

export function ProfileSettingsPage() {
  const { apiBaseUrl, session, setSession } = useAuth();
  const [displayName, setDisplayName] = useState(session?.user.displayName ?? '');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setError(null);
    setSaved(null);
    try {
      const res = await updateProfile(apiBaseUrl, session.token, displayName);
      setSession({ ...session, user: res.user });
      setSaved('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Profile update failed');
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">User Profile Settings</h1>
      {error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </div>
      )}
      {saved && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {saved}
        </div>
      )}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <p className="text-xs text-slate-500">Email: {session?.user.email}</p>
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Display Name
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Save Profile
        </button>
      </form>
    </div>
  );
}

export function TeamPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const orgId = session?.activeOrganization.id ?? '';
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'manager' | 'member'>('member');
  const [lastToken, setLastToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ['members', orgId],
    queryFn: () => fetchMembers(apiBaseUrl, session!.token, orgId),
    enabled: Boolean(session && orgId),
  });

  const invitesQuery = useQuery({
    queryKey: ['invitations', orgId],
    queryFn: () => fetchInvitations(apiBaseUrl, session!.token, orgId),
    enabled: Boolean(
      session && orgId && ['owner', 'admin'].includes(session.activeOrganization.role),
    ),
  });

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setError(null);
    try {
      const res = await createInvitation(apiBaseUrl, session.token, orgId, {
        email: inviteEmail,
        role: inviteRole,
      });
      setLastToken(res.inviteToken);
      setInviteEmail('');
      await queryClient.invalidateQueries({ queryKey: ['invitations'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invitation failed');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Team &amp; Permissions Management</h1>
        <p className="text-sm text-slate-600">
          Server-enforced RBAC roles (Owner, Admin, Manager, Member) and single-use invitations.
        </p>
      </div>

      {error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold">Members</h2>
        <ul className="space-y-2 text-sm">
          {(membersQuery.data?.members ?? []).map((m) => (
            <li
              key={m.userId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
            >
              <div>
                <strong>{m.displayName}</strong> ({m.email}) ·{' '}
                <span className="text-xs text-slate-500">{m.status}</span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label={`Role for ${m.email}`}
                  value={m.role}
                  onChange={(e) =>
                    void updateMemberRole(
                      apiBaseUrl,
                      session!.token,
                      orgId,
                      m.userId,
                      e.target.value as OrgRole,
                    )
                      .then(() => queryClient.invalidateQueries({ queryKey: ['members'] }))
                      .catch((err) =>
                        setError(err instanceof Error ? err.message : 'Role update failed'),
                      )
                  }
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="owner">owner</option>
                  <option value="admin">admin</option>
                  <option value="manager">manager</option>
                  <option value="member">member</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    void suspendMember(apiBaseUrl, session!.token, orgId, m.userId)
                      .then(() => queryClient.invalidateQueries({ queryKey: ['members'] }))
                      .catch((err) =>
                        setError(err instanceof Error ? err.message : 'Suspend failed'),
                      )
                  }
                  className="rounded border border-red-200 bg-white px-2 py-1 text-xs text-red-700"
                >
                  Suspend
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="text-base font-semibold">Invite Team Member</h2>
        <form onSubmit={(e) => void handleInvite(e)} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Email
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Role
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as 'admin' | 'manager' | 'member')}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="member">member</option>
              <option value="manager">manager</option>
              <option value="admin">admin</option>
            </select>
          </label>
          <button
            type="submit"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Send Invitation
          </button>
        </form>

        {lastToken && (
          <p className="rounded-lg bg-slate-50 p-2 text-xs font-mono text-slate-700">
            Generated single-use token: {lastToken}
          </p>
        )}

        <ul className="space-y-2 text-xs">
          {(invitesQuery.data?.invitations ?? []).map((inv) => (
            <li
              key={inv.id}
              className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
            >
              <span>
                {inv.email} ({inv.role}) ·{' '}
                {inv.acceptedAt ? 'accepted' : inv.revokedAt ? 'revoked' : 'pending'}
              </span>
              {!inv.acceptedAt && !inv.revokedAt && (
                <button
                  type="button"
                  onClick={() =>
                    void revokeInvitation(apiBaseUrl, session!.token, orgId, inv.id).then(() =>
                      queryClient.invalidateQueries({ queryKey: ['invitations'] }),
                    )
                  }
                  className="rounded border border-red-200 bg-white px-2 py-0.5 text-red-700"
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
