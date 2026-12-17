import { useCallback, useEffect, useState } from 'react';
import { fetchSystemStatus, type SystemStatusSnapshot } from './lib/api';

const DEFAULT_API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000';

interface AppProps {
  apiBaseUrl?: string;
}

export function App({ apiBaseUrl = DEFAULT_API_BASE_URL }: AppProps) {
  const [status, setStatus] = useState<SystemStatusSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const snapshot = await fetchSystemStatus(apiBaseUrl);
      setStatus(snapshot);
    } catch (error) {
      setStatus(null);
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to reach OrbitDesk API service.',
      );
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  return (
    <div className="page">
      <header className="header">
        <div>
          <p className="eyebrow">OrbitDesk · Milestone 0 Foundation</p>
          <h1>AI Business Workflow Intelligence Platform</h1>
          <p className="subtitle">
            Ask once. Understand everything. Execute approved actions across your business tools.
          </p>
        </div>
        <button
          type="button"
          className="refresh-btn"
          onClick={() => void loadStatus()}
          disabled={loading}
        >
          {loading ? 'Checking…' : 'Refresh status'}
        </button>
      </header>

      <main className="grid">
        <section className="card" aria-labelledby="system-status-heading">
          <h2 id="system-status-heading">System Health &amp; Readiness</h2>

          {loading && (
            <p className="status-note" aria-live="polite">
              Checking API and infrastructure dependencies…
            </p>
          )}

          {errorMessage && (
            <div className="alert-error" role="alert">
              <strong>Connection error:</strong> {errorMessage}
            </div>
          )}

          {status && !loading && (
            <div className="status-details">
              <dl className="kv-list">
                <div>
                  <dt>API Service</dt>
                  <dd>
                    <span className="badge badge-ok">{status.health.status}</span>{' '}
                    {status.health.service} v{status.health.version}
                  </dd>
                </div>
                <div>
                  <dt>Readiness</dt>
                  <dd>
                    <span
                      className={
                        status.readiness.status === 'ready'
                          ? 'badge badge-ok'
                          : 'badge badge-degraded'
                      }
                    >
                      {status.readiness.status}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Request ID</dt>
                  <dd>
                    <code>{status.requestId}</code>
                  </dd>
                </div>
              </dl>

              <h3>Dependencies</h3>
              <ul className="dep-list">
                {Object.entries(status.readiness.dependencies).map(([name, dep]) => (
                  <li key={name} className="dep-item">
                    <span className="dep-name">{name}</span>
                    <span className={dep.status === 'ok' ? 'badge badge-ok' : 'badge badge-error'}>
                      {dep.status}
                    </span>
                    <span className="dep-latency">{dep.latencyMs} ms</span>
                    {dep.message && <span className="dep-msg">{dep.message}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="foundation-scope-heading">
          <h2 id="foundation-scope-heading">Foundation Scope</h2>
          <p>
            This shell confirms live connectivity to the OrbitDesk TypeScript API and its PostgreSQL
            and Redis dependencies. Authentication, multi-tenant organization context, Jira
            integration, and approval-gated AI workflows will be added incrementally in subsequent
            milestones.
          </p>
        </section>
      </main>
    </div>
  );
}
