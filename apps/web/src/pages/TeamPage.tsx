import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { OrgRole } from '@orbitdesk/contracts';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardTitle,
  PageHeader,
  statusToBadgeTone,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  createInvitation,
  fetchInvitations,
  fetchMembers,
  revokeInvitation,
  suspendMember,
  updateMemberRole,
} from '../lib/api';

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
      <PageHeader
        title="Team & Permissions Management"
        description="Server-enforced RBAC roles (Owner, Admin, Manager, Member) and single-use invitations."
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      <Card as="section">
        <CardTitle className="mb-3">Members</CardTitle>
        <ul className="space-y-2 text-sm">
          {(membersQuery.data?.members ?? []).map((m) => (
            <li
              key={m.userId}
              className="orbit-subsurface flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5"
            >
              <div className="flex items-center gap-2">
                <strong className="orbit-text-primary">{m.displayName}</strong>{' '}
                <span className="font-mono text-xs orbit-text-secondary">({m.email})</span>
                <Badge tone={statusToBadgeTone(m.status)}>{m.status}</Badge>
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
                  className="rounded-lg px-2 py-1 text-xs"
                >
                  <option value="owner">owner</option>
                  <option value="admin">admin</option>
                  <option value="manager">manager</option>
                  <option value="member">member</option>
                </select>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() =>
                    void suspendMember(apiBaseUrl, session!.token, orgId, m.userId)
                      .then(() => queryClient.invalidateQueries({ queryKey: ['members'] }))
                      .catch((err) =>
                        setError(err instanceof Error ? err.message : 'Suspend failed'),
                      )
                  }
                >
                  Suspend
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card as="section" className="space-y-4">
        <CardTitle>Invite Team Member</CardTitle>
        <form onSubmit={(e) => void handleInvite(e)} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
            Email
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="rounded-xl px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
            Role
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as 'admin' | 'manager' | 'member')}
              className="rounded-xl px-3 py-2 text-sm"
            >
              <option value="member">member</option>
              <option value="manager">manager</option>
              <option value="admin">admin</option>
            </select>
          </label>
          <Button type="submit">Send Invitation</Button>
        </form>

        {lastToken && (
          <p className="orbit-subsurface rounded-xl p-3 font-mono text-xs text-cyan-400">
            Generated single-use token: {lastToken}
          </p>
        )}

        <ul className="space-y-2 text-xs">
          {(invitesQuery.data?.invitations ?? []).map((inv) => {
            const state = inv.acceptedAt ? 'accepted' : inv.revokedAt ? 'revoked' : 'pending';
            return (
              <li
                key={inv.id}
                className="orbit-subsurface flex items-center justify-between rounded-xl px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="orbit-text-primary">
                    {inv.email} ({inv.role})
                  </span>
                  <Badge tone={statusToBadgeTone(state)}>{state}</Badge>
                </div>
                {state === 'pending' && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      void revokeInvitation(apiBaseUrl, session!.token, orgId, inv.id).then(() =>
                        queryClient.invalidateQueries({ queryKey: ['invitations'] }),
                      )
                    }
                  >
                    Revoke
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
