import { useState, type FormEvent } from 'react';
import { AlertBanner, Button, Card, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { updateProfile } from '../lib/api';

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
    <div className="space-y-6">
      <PageHeader
        title="User Profile Settings"
        description="Update your display name across organizations."
      />
      {error && <AlertBanner tone="error">{error}</AlertBanner>}
      {saved && <AlertBanner tone="success">{saved}</AlertBanner>}
      <Card className="max-w-md">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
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
          <Button type="submit">Save Profile</Button>
        </form>
      </Card>
    </div>
  );
}
