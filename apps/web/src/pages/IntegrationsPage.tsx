import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  connectGitHub,
  connectGoogleDrive,
  connectJira,
  connectSlack,
  deleteConnection,
  fetchIntegrations,
  fetchJiraIssues,
  syncConnection,
} from '../lib/api';

export function IntegrationsPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [activeForm, setActiveForm] = useState<'jira' | 'slack' | 'google_drive' | 'github'>(
    'jira',
  );
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Jira fields
  const [jiraUrl, setJiraUrl] = useState('');
  const [jiraEmail, setJiraEmail] = useState('');
  const [jiraToken, setJiraToken] = useState('');

  // Slack fields
  const [slackUrl, setSlackUrl] = useState('https://slack.com');
  const [slackToken, setSlackToken] = useState('');

  // Drive fields
  const [driveUrl, setDriveUrl] = useState('https://www.googleapis.com');
  const [driveToken, setDriveToken] = useState('');

  // GitHub fields
  const [ghUrl, setGhUrl] = useState('https://api.github.com');
  const [ghToken, setGhToken] = useState('');
  const [ghOwner, setGhOwner] = useState('');
  const [ghRepo, setGhRepo] = useState('');

  const connectionsQuery = useQuery({
    queryKey: ['integrations', session?.activeOrganization.id],
    queryFn: () => fetchIntegrations(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const issuesQuery = useQuery({
    queryKey: ['jira-issues', session?.activeOrganization.id],
    queryFn: () => fetchJiraIssues(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  async function refreshAll() {
    await queryClient.invalidateQueries({ queryKey: ['integrations'] });
    await queryClient.invalidateQueries({ queryKey: ['jira-issues'] });
    await queryClient.invalidateQueries({ queryKey: ['knowledge-status'] });
  }

  async function handleConnect(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setError(null);
    setBusyId('connect');
    try {
      if (activeForm === 'jira') {
        await connectJira(apiBaseUrl, session.token, {
          baseUrl: jiraUrl,
          email: jiraEmail,
          apiToken: jiraToken,
        });
        setJiraToken('');
      } else if (activeForm === 'slack') {
        await connectSlack(apiBaseUrl, session.token, { baseUrl: slackUrl, botToken: slackToken });
        setSlackToken('');
      } else if (activeForm === 'google_drive') {
        await connectGoogleDrive(apiBaseUrl, session.token, {
          baseUrl: driveUrl,
          accessToken: driveToken,
        });
        setDriveToken('');
      } else {
        await connectGitHub(apiBaseUrl, session.token, {
          baseUrl: ghUrl,
          token: ghToken,
          owner: ghOwner,
          repo: ghRepo,
        });
        setGhToken('');
      }
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed connecting integration');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Connected Applications</h1>
        <p className="text-sm text-slate-600">
          Connect Jira, Slack, Google Drive, and GitHub with AES-256-GCM encrypted credentials.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap gap-2">
          {(
            [
              ['jira', 'Jira Cloud'],
              ['slack', 'Slack'],
              ['google_drive', 'Google Drive'],
              ['github', 'GitHub'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveForm(id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                activeForm === id
                  ? 'bg-indigo-600 text-white'
                  : 'border border-slate-300 bg-white text-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div
            className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
            role="alert"
          >
            {error}
          </div>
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
            <button
              type="submit"
              disabled={busyId === 'connect'}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {busyId === 'connect' ? 'Connecting…' : `Connect ${activeForm}`}
            </button>
          </div>
        </form>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold">
          Active Connections ({connectionsQuery.data?.connections.length ?? 0})
        </h2>
        <ul className="space-y-2">
          {(connectionsQuery.data?.connections ?? []).map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"
            >
              <div>
                <span className="font-semibold uppercase text-indigo-700">{c.provider}</span> ·{' '}
                <span className="font-medium text-slate-900">{c.displayName}</span>
                <span className="ml-2 text-xs text-slate-500">
                  {c.lastSyncedAt ? `Last synced: ${c.lastSyncedAt}` : 'Not yet synced'}
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busyId === c.id}
                  onClick={() => {
                    setBusyId(c.id);
                    void syncConnection(apiBaseUrl, session!.token, c.provider, c.id)
                      .then(refreshAll)
                      .catch((err) => setError(err instanceof Error ? err.message : 'Sync failed'))
                      .finally(() => setBusyId(null));
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {busyId === c.id ? 'Syncing…' : 'Sync'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void deleteConnection(apiBaseUrl, session!.token, c.id).then(refreshAll)
                  }
                  className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  Disconnect
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold">
          Synced Jira Issues ({issuesQuery.data?.issues.length ?? 0})
        </h2>
        <ul className="space-y-2 text-sm">
          {(issuesQuery.data?.issues ?? []).map((issue) => (
            <li key={issue.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <strong>{issue.key}</strong> · {issue.title}{' '}
              <span className="text-xs text-slate-500">
                ({issue.priority ?? 'Medium'} · {issue.status ?? 'Open'} · {issue.visibility})
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
