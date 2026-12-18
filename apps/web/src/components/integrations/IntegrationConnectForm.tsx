import { useState, type FormEvent } from 'react';
import { connectGitHub, connectGoogleDrive, connectJira, connectSlack } from '../../lib/api';
import { AlertBanner, Button, Card } from '../ui';

type ProviderTab = 'jira' | 'slack' | 'google_drive' | 'github';

const PROVIDER_TABS: Array<[ProviderTab, string]> = [
  ['jira', 'Jira Cloud'],
  ['slack', 'Slack'],
  ['google_drive', 'Google Drive'],
  ['github', 'GitHub'],
];

export function IntegrationConnectForm({
  apiBaseUrl,
  token,
  onConnected,
}: {
  apiBaseUrl: string;
  token: string;
  onConnected: () => Promise<void>;
}) {
  const [activeForm, setActiveForm] = useState<ProviderTab>('jira');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [jiraUrl, setJiraUrl] = useState('');
  const [jiraEmail, setJiraEmail] = useState('');
  const [jiraToken, setJiraToken] = useState('');

  const [slackUrl, setSlackUrl] = useState('https://slack.com');
  const [slackToken, setSlackToken] = useState('');

  const [driveUrl, setDriveUrl] = useState('https://www.googleapis.com');
  const [driveToken, setDriveToken] = useState('');

  const [ghUrl, setGhUrl] = useState('https://api.github.com');
  const [ghToken, setGhToken] = useState('');
  const [ghOwner, setGhOwner] = useState('');
  const [ghRepo, setGhRepo] = useState('');

  async function handleConnect(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (activeForm === 'jira') {
        await connectJira(apiBaseUrl, token, {
          baseUrl: jiraUrl,
          email: jiraEmail,
          apiToken: jiraToken,
        });
        setJiraToken('');
      } else if (activeForm === 'slack') {
        await connectSlack(apiBaseUrl, token, { baseUrl: slackUrl, botToken: slackToken });
        setSlackToken('');
      } else if (activeForm === 'google_drive') {
        await connectGoogleDrive(apiBaseUrl, token, {
          baseUrl: driveUrl,
          accessToken: driveToken,
        });
        setDriveToken('');
      } else {
        await connectGitHub(apiBaseUrl, token, {
          baseUrl: ghUrl,
          token: ghToken,
          owner: ghOwner,
          repo: ghRepo,
        });
        setGhToken('');
      }
      await onConnected();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed connecting integration');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap gap-2">
        {PROVIDER_TABS.map(([id, label]) => (
          <Button
            key={id}
            variant={activeForm === id ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setActiveForm(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      {error && (
        <AlertBanner tone="error" className="mb-3">
          {error}
        </AlertBanner>
      )}

      <form onSubmit={(e) => void handleConnect(e)} className="grid gap-3 sm:grid-cols-3">
        {activeForm === 'jira' && (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Jira Site URL
              <input
                type="url"
                required
                value={jiraUrl}
                onChange={(e) => setJiraUrl(e.target.value)}
                placeholder="https://your-site.atlassian.net"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Jira Account Email
              <input
                type="email"
                required
                value={jiraEmail}
                onChange={(e) => setJiraEmail(e.target.value)}
                placeholder="ops@company.com"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Jira API Token
              <input
                type="password"
                required
                value={jiraToken}
                onChange={(e) => setJiraToken(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </>
        )}

        {activeForm === 'slack' && (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Slack API URL
              <input
                type="url"
                required
                value={slackUrl}
                onChange={(e) => setSlackUrl(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 sm:col-span-2">
              Slack Bot Token
              <input
                type="password"
                required
                value={slackToken}
                onChange={(e) => setSlackToken(e.target.value)}
                placeholder="xoxb-..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </>
        )}

        {activeForm === 'google_drive' && (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Google API URL
              <input
                type="url"
                required
                value={driveUrl}
                onChange={(e) => setDriveUrl(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 sm:col-span-2">
              OAuth Access Token
              <input
                type="password"
                required
                value={driveToken}
                onChange={(e) => setDriveToken(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </>
        )}

        {activeForm === 'github' && (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              GitHub API URL
              <input
                type="url"
                required
                value={ghUrl}
                onChange={(e) => setGhUrl(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Owner / Org
              <input
                type="text"
                required
                value={ghOwner}
                onChange={(e) => setGhOwner(e.target.value)}
                placeholder="acme"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Repository
              <input
                type="text"
                required
                value={ghRepo}
                onChange={(e) => setGhRepo(e.target.value)}
                placeholder="payments"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 sm:col-span-3">
              Personal Access / App Token
              <input
                type="password"
                required
                value={ghToken}
                onChange={(e) => setGhToken(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </>
        )}

        <div className="sm:col-span-3">
          <Button type="submit" disabled={busy}>
            {busy ? 'Connecting…' : `Connect ${activeForm}`}
          </Button>
        </div>
      </form>
    </Card>
  );
}
