import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  askAssistant,
  confirmToolExecution,
  connectJira,
  fetchAuditEvents,
  fetchBillingSnapshot,
  fetchIntegrations,
  fetchJiraIssues,
  fetchOrganizations,
  fetchSystemStatus,
  fetchWorkflowDetail,
  fetchWorkflows,
  loginUser,
  logoutUser,
  registerUser,
  rejectToolExecution,
  resumeWorkflow,
  startJiraTriage,
  switchOrganization,
  syncConnection,
  type AssistantReply,
  type AuthSession,
  type BillingSnapshot,
  type IntegrationConnectionSummary,
  type JiraIssueItem,
  type OrganizationSummary,
  type SystemStatusSnapshot,
  type WorkflowDetail,
  type WorkflowSummary,
} from './lib/api';
import type { AuditEvent } from '@orbitdesk/contracts';

const DEFAULT_API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000';

type WorkspaceTab = 'workflows' | 'integrations' | 'assistant' | 'billing' | 'audit';

interface AppProps {
  apiBaseUrl?: string;
}

export function App({ apiBaseUrl = DEFAULT_API_BASE_URL }: AppProps) {
  const [status, setStatus] = useState<SystemStatusSnapshot | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [session, setSession] = useState<AuthSession | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('workflows');
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [orgs, setOrgs] = useState<OrganizationSummary[]>([]);
  const [connections, setConnections] = useState<IntegrationConnectionSummary[]>([]);
  const [issues, setIssues] = useState<JiraIssueItem[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [selectedWorkflow, setSelectedWorkflow] = useState<WorkflowDetail | null>(null);
  const [billing, setBilling] = useState<BillingSnapshot | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);

  // Jira connect form state
  const [jiraUrl, setJiraUrl] = useState('');
  const [jiraEmail, setJiraEmail] = useState('');
  const [jiraToken, setJiraToken] = useState('');
  const [triageProjectKey, setTriageProjectKey] = useState('OPS');

  // Assistant state
  const [question, setQuestion] = useState('');
  const [assistantReplies, setAssistantReplies] = useState<AssistantReply[]>([]);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const snapshot = await fetchSystemStatus(apiBaseUrl);
      setStatus(snapshot);
    } catch (error) {
      setStatus(null);
      setStatusError(
        error instanceof Error ? error.message : 'Unable to reach OrbitDesk API service.',
      );
    } finally {
      setLoadingStatus(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const loadWorkspaceData = useCallback(
    async (auth: AuthSession) => {
      setWorkspaceError(null);
      try {
        const [orgData, intData, issueData, wfData, billData] = await Promise.all([
          fetchOrganizations(apiBaseUrl, auth.token),
          fetchIntegrations(apiBaseUrl, auth.token),
          fetchJiraIssues(apiBaseUrl, auth.token),
          fetchWorkflows(apiBaseUrl, auth.token),
          fetchBillingSnapshot(apiBaseUrl, auth.token),
        ]);
        setOrgs(orgData.organizations);
        setConnections(intData.connections);
        setIssues(issueData.issues);
        setWorkflows(wfData.workflows);
        setBilling(billData);

        if (wfData.workflows[0]) {
          const detail = await fetchWorkflowDetail(apiBaseUrl, auth.token, wfData.workflows[0].id);
          setSelectedWorkflow(detail);
        } else {
          setSelectedWorkflow(null);
        }

        if (['owner', 'admin', 'manager'].includes(auth.activeOrganization.role)) {
          const auditData = await fetchAuditEvents(apiBaseUrl, auth.token);
          setAuditEvents(auditData.events);
        } else {
          setAuditEvents([]);
        }
      } catch (error) {
        setWorkspaceError(
          error instanceof Error ? error.message : 'Failed loading workspace data.',
        );
      }
    },
    [apiBaseUrl],
  );

  async function handleAuthSubmit(event: FormEvent) {
    event.preventDefault();
    setAuthError(null);
    setBusyAction('auth');
    try {
      const nextSession =
        authMode === 'login'
          ? await loginUser(apiBaseUrl, { email, password })
          : await registerUser(apiBaseUrl, {
              email,
              password,
              displayName,
              organizationName,
            });
      setSession(nextSession);
      setPassword('');
      await loadWorkspaceData(nextSession);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Authentication failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSignOut() {
    if (!session) return;
    await logoutUser(apiBaseUrl, session.token).catch(() => {});
    setSession(null);
    setSelectedWorkflow(null);
    setAssistantReplies([]);
  }

  async function handleSwitchOrg(orgId: string) {
    if (!session) return;
    setBusyAction('switch');
    try {
      const res = await switchOrganization(apiBaseUrl, session.token, orgId);
      const updated = { ...session, activeOrganization: res.activeOrganization };
      setSession(updated);
      await loadWorkspaceData(updated);
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : 'Failed switching organization.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleStartTriage(event: FormEvent) {
    event.preventDefault();
    if (!session) return;
    setBusyAction('triage');
    setWorkspaceError(null);
    try {
      const res = await startJiraTriage(apiBaseUrl, session.token, triageProjectKey);
      await loadWorkspaceData(session);
      const detail = await fetchWorkflowDetail(apiBaseUrl, session.token, res.workflowRun.id);
      setSelectedWorkflow(detail);
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : 'Failed starting workflow.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproveOrReject(executionId: string, approve: boolean) {
    if (!session) return;
    setBusyAction(executionId);
    setWorkspaceError(null);
    try {
      if (approve) {
        await confirmToolExecution(apiBaseUrl, session.token, executionId);
      } else {
        await rejectToolExecution(apiBaseUrl, session.token, executionId);
      }
      if (selectedWorkflow) {
        await resumeWorkflow(apiBaseUrl, session.token, selectedWorkflow.workflowRun.id);
      }
      await loadWorkspaceData(session);
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : 'Approval action failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConnectJira(event: FormEvent) {
    event.preventDefault();
    if (!session) return;
    setBusyAction('connect-jira');
    setWorkspaceError(null);
    try {
      await connectJira(apiBaseUrl, session.token, {
        baseUrl: jiraUrl,
        email: jiraEmail,
        apiToken: jiraToken,
      });
      setJiraToken('');
      await loadWorkspaceData(session);
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : 'Failed connecting Jira.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAskAssistant(event: FormEvent) {
    event.preventDefault();
    if (!session || !question.trim()) return;
    setBusyAction('ask');
    setWorkspaceError(null);
    try {
      const reply = await askAssistant(apiBaseUrl, session.token, question.trim());
      setAssistantReplies((prev) => [reply, ...prev]);
      setQuestion('');
      await loadWorkspaceData(session);
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : 'Assistant request failed.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="page">
      <header className="header">
        <div>
          <p className="eyebrow">OrbitDesk · AI Business Workflow Intelligence</p>
          <h1>Ask once. Understand everything. Execute approved actions.</h1>
          <p className="subtitle">
            Permission-aware cross-platform retrieval, durable workflows, and human-approved MCP
            tool execution.
          </p>
        </div>
        <div className="header-actions">
          {session && (
            <div className="org-switcher">
              <label htmlFor="org-select" className="sr-only">
                Active Organization
              </label>
              <select
                id="org-select"
                value={session.activeOrganization.id}
                onChange={(e) => void handleSwitchOrg(e.target.value)}
                disabled={busyAction !== null}
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.role})
                  </option>
                ))}
              </select>
              <button type="button" className="secondary-btn" onClick={() => void handleSignOut()}>
                Sign out
              </button>
            </div>
          )}
          <button
            type="button"
            className="refresh-btn"
            onClick={() => void loadStatus()}
            disabled={loadingStatus}
          >
            {loadingStatus ? 'Checking…' : 'Refresh status'}
          </button>
        </div>
      </header>

      <main className="grid">
        <section className="card" aria-labelledby="system-status-heading">
          <h2 id="system-status-heading">System Health &amp; Readiness</h2>

          {loadingStatus && (
            <p className="status-note" aria-live="polite">
              Checking API and infrastructure dependencies…
            </p>
          )}

          {statusError && (
            <div className="alert-error" role="alert">
              <strong>Connection error:</strong> {statusError}
            </div>
          )}

          {status && !loadingStatus && (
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

        {!session ? (
          <section className="card" aria-labelledby="auth-heading">
            <div className="row-between">
              <h2 id="auth-heading">
                {authMode === 'login' ? 'Sign In to Workspace' : 'Create Organization'}
              </h2>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
              >
                {authMode === 'login'
                  ? 'Need an organization? Register'
                  : 'Already registered? Sign in'}
              </button>
            </div>

            {authError && (
              <div className="alert-error" role="alert">
                {authError}
              </div>
            )}

            <form className="form-grid" onSubmit={(e) => void handleAuthSubmit(e)}>
              <label>
                Email
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@orbitdesk.demo"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                />
              </label>
              {authMode === 'register' && (
                <>
                  <label>
                    Display Name
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex Rivera"
                    />
                  </label>
                  <label>
                    Organization Name
                    <input
                      type="text"
                      required
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder="Acme Operations"
                    />
                  </label>
                </>
              )}
              <button type="submit" className="refresh-btn" disabled={busyAction === 'auth'}>
                {busyAction === 'auth'
                  ? 'Authenticating…'
                  : authMode === 'login'
                    ? 'Sign in'
                    : 'Register & Create Org'}
              </button>
            </form>
          </section>
        ) : (
          <section className="card" aria-label="OrbitDesk Workspace">
            <nav className="tabs" role="tablist" aria-label="Workspace Sections">
              {(
                [
                  ['workflows', 'Workflows & Approvals'],
                  ['integrations', 'Integrations'],
                  ['assistant', 'Assistant'],
                  ['billing', 'Billing & Usage'],
                  ['audit', 'Audit Log'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tabId}
                  className={activeTab === tabId ? 'tab-btn active' : 'tab-btn'}
                  onClick={() => setActiveTab(tabId)}
                >
                  {label}
                </button>
              ))}
            </nav>

            {workspaceError && (
              <div className="alert-error" role="alert">
                {workspaceError}
              </div>
            )}

            {activeTab === 'workflows' && (
              <div role="tabpanel" className="tab-panel">
                <form className="inline-form" onSubmit={(e) => void handleStartTriage(e)}>
                  <label>
                    Target Jira Project Key
                    <input
                      type="text"
                      value={triageProjectKey}
                      onChange={(e) => setTriageProjectKey(e.target.value)}
                      required
                    />
                  </label>
                  <button type="submit" className="refresh-btn" disabled={busyAction === 'triage'}>
                    {busyAction === 'triage' ? 'Launching…' : 'Run Jira Triage Workflow'}
                  </button>
                </form>

                {selectedWorkflow ? (
                  <div className="workflow-box">
                    <h3>
                      Run <code>{selectedWorkflow.workflowRun.id.slice(0, 8)}</code> ·{' '}
                      <span className="badge badge-degraded">
                        {selectedWorkflow.workflowRun.status}
                      </span>
                    </h3>
                    {selectedWorkflow.workflowRun.summary?.answer && (
                      <p className="summary-text">{selectedWorkflow.workflowRun.summary.answer}</p>
                    )}

                    <h4>Proposed Actions (Human Approval Gate)</h4>
                    {selectedWorkflow.toolExecutions.length === 0 ? (
                      <p className="status-note">No pending tool actions for this run.</p>
                    ) : (
                      <ul className="dep-list">
                        {selectedWorkflow.toolExecutions.map((exec) => (
                          <li key={exec.id} className="dep-item">
                            <div>
                              <strong>{exec.toolName}</strong>{' '}
                              <span className="badge badge-degraded">{exec.status}</span>
                              <div className="mono-small">{JSON.stringify(exec.input)}</div>
                            </div>
                            {exec.status === 'pending_approval' && (
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="refresh-btn"
                                  disabled={busyAction === exec.id}
                                  onClick={() => void handleApproveOrReject(exec.id, true)}
                                >
                                  Approve &amp; Execute
                                </button>
                                <button
                                  type="button"
                                  className="secondary-btn"
                                  disabled={busyAction === exec.id}
                                  onClick={() => void handleApproveOrReject(exec.id, false)}
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <p className="status-note">
                    No workflows run yet. Connect Jira and launch a triage workflow.
                  </p>
                )}

                {workflows.length > 0 && (
                  <div className="sub-list">
                    <h4>Recent Workflow Runs</h4>
                    <ul>
                      {workflows.map((w) => (
                        <li key={w.id}>
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() =>
                              void fetchWorkflowDetail(apiBaseUrl, session.token, w.id).then(
                                setSelectedWorkflow,
                              )
                            }
                          >
                            {w.workflowType} ({w.status})
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'integrations' && (
              <div role="tabpanel" className="tab-panel">
                <form className="form-grid" onSubmit={(e) => void handleConnectJira(e)}>
                  <label>
                    Jira Site URL
                    <input
                      type="url"
                      required
                      value={jiraUrl}
                      onChange={(e) => setJiraUrl(e.target.value)}
                      placeholder="https://your-site.atlassian.net"
                    />
                  </label>
                  <label>
                    Jira Account Email
                    <input
                      type="email"
                      required
                      value={jiraEmail}
                      onChange={(e) => setJiraEmail(e.target.value)}
                      placeholder="ops@company.com"
                    />
                  </label>
                  <label>
                    Jira API Token
                    <input
                      type="password"
                      required
                      value={jiraToken}
                      onChange={(e) => setJiraToken(e.target.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    className="refresh-btn"
                    disabled={busyAction === 'connect-jira'}
                  >
                    Connect Jira
                  </button>
                </form>

                <h3>Connected Sources ({connections.length})</h3>
                <ul className="dep-list">
                  {connections.map((c) => (
                    <li key={c.id} className="dep-item">
                      <span>
                        <strong>{c.provider}</strong> · {c.displayName}
                      </span>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() =>
                          void syncConnection(apiBaseUrl, session.token, c.provider, c.id).then(
                            () => loadWorkspaceData(session),
                          )
                        }
                      >
                        Sync Now
                      </button>
                    </li>
                  ))}
                </ul>

                <h3>Synced Jira Issues ({issues.length})</h3>
                <ul className="dep-list">
                  {issues.map((i) => (
                    <li key={i.id} className="dep-item">
                      <strong>{i.key}</strong> {i.title} ({i.priority ?? 'Medium'} ·{' '}
                      {i.status ?? 'Open'})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {activeTab === 'assistant' && (
              <div role="tabpanel" className="tab-panel">
                <form className="inline-form" onSubmit={(e) => void handleAskAssistant(e)}>
                  <label className="grow">
                    Ask across Jira, Slack, and Google Drive
                    <input
                      type="text"
                      required
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="What recurring checkout webhook timeout problems exist?"
                    />
                  </label>
                  <button type="submit" className="refresh-btn" disabled={busyAction === 'ask'}>
                    {busyAction === 'ask' ? 'Analyzing…' : 'Ask'}
                  </button>
                </form>

                {assistantReplies.map((reply) => (
                  <article key={reply.id} className="workflow-box">
                    <p>{reply.content}</p>
                    {reply.abstained && (
                      <p className="badge badge-degraded">Abstained: insufficient evidence</p>
                    )}
                    {reply.citations.length > 0 && (
                      <ul>
                        {reply.citations.map((cit) => (
                          <li key={cit.sourceRef}>
                            <strong>
                              [{cit.provider}] {cit.sourceRef}
                            </strong>
                            : {cit.excerpt}
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>
            )}

            {activeTab === 'billing' && billing && (
              <div role="tabpanel" className="tab-panel">
                <dl className="kv-list">
                  <div>
                    <dt>Plan</dt>
                    <dd>{billing.planCode}</dd>
                  </div>
                  <div>
                    <dt>Monthly AI Requests</dt>
                    <dd>
                      {billing.usage.aiRequests} / {billing.limits.aiRequestsPerMonth}
                    </dd>
                  </div>
                  <div>
                    <dt>Workflow Runs</dt>
                    <dd>{billing.usage.workflowRuns}</dd>
                  </div>
                  <div>
                    <dt>Input / Output Tokens</dt>
                    <dd>
                      {billing.usage.tokensInput} / {billing.usage.tokensOutput}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            {activeTab === 'audit' && (
              <div role="tabpanel" className="tab-panel">
                <ul className="dep-list">
                  {auditEvents.map((evt) => (
                    <li key={evt.id} className="dep-item">
                      <strong>{evt.action}</strong> ({evt.resourceType}) ·{' '}
                      <code>{evt.createdAt}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
