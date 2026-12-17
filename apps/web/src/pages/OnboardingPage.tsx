import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { acceptInvitation, createOrganization, fetchOrganizations } from '../lib/api';

export function OnboardingPage() {
  const { apiBaseUrl, session, setSession } = useAuth();
  const queryClient = useQueryClient();
  const [orgName, setOrgName] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateOrg(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setError(null);
    setFeedback(null);
    try {
      const res = await createOrganization(apiBaseUrl, session.token, orgName);
      setSession({ ...session, activeOrganization: res.organization });
      setOrgName('');
      await queryClient.invalidateQueries();
      setFeedback(`Created and switched to "${res.organization.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed creating organization');
    }
  }

  async function handleAcceptInvite(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setError(null);
    setFeedback(null);
    try {
      const res = await acceptInvitation(apiBaseUrl, session.token, inviteToken);
      const orgsRes = await fetchOrganizations(apiBaseUrl, session.token);
      const joined = orgsRes.organizations.find((o) => o.id === res.organizationId);
      if (joined) {
        setSession({ ...session, activeOrganization: joined });
      }
      setInviteToken('');
      await queryClient.invalidateQueries();
      setFeedback(`Joined organization with role "${res.role}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed accepting invitation');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Organization Onboarding</h1>
        <p className="text-sm text-slate-600">
          Create a new tenant workspace or accept a single-use organization invitation.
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
      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <form
          onSubmit={(e) => void handleCreateOrg(e)}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <h2 className="text-base font-semibold">Create New Organization</h2>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Organization Name
            <input
              type="text"
              required
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="Northstar Engineering"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Create Organization
          </button>
        </form>

        <form
          onSubmit={(e) => void handleAcceptInvite(e)}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <h2 className="text-base font-semibold">Accept Organization Invitation</h2>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Invitation Token
            <input
              type="text"
              required
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              placeholder="Paste single-use invitation token"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900"
          >
            Accept Invitation
          </button>
        </form>
      </div>
    </div>
  );
}
