import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { AlertBanner, Button, Card, CardTitle, PageHeader } from '../components/ui';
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
      <PageHeader
        title="Organization Onboarding"
        description="Create a new tenant workspace or accept a single-use organization invitation."
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}
      {feedback && <AlertBanner tone="success">{feedback}</AlertBanner>}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <form onSubmit={(e) => void handleCreateOrg(e)} className="space-y-3">
            <CardTitle>Create New Organization</CardTitle>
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
            <Button type="submit">Create Organization</Button>
          </form>
        </Card>

        <Card>
          <form onSubmit={(e) => void handleAcceptInvite(e)} className="space-y-3">
            <CardTitle>Accept Organization Invitation</CardTitle>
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
            <Button variant="secondary" type="submit">
              Accept Invitation
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
