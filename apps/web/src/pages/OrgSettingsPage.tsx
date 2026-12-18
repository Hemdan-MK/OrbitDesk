import { useState, type FormEvent } from 'react';
import { AlertBanner, Button, Card, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { updateOrganization } from '../lib/api';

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
    <div className="space-y-6">
      <PageHeader
        title="Organization Settings"
        description="Manage tenant identity and workspace display settings."
      />
      {error && <AlertBanner tone="error">{error}</AlertBanner>}
      {saved && <AlertBanner tone="success">{saved}</AlertBanner>}
      <Card className="max-w-md">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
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
          <Button type="submit">Save Organization</Button>
        </form>
      </Card>
    </div>
  );
}
