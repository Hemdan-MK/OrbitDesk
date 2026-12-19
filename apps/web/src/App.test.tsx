import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ColdStartGate } from './components/ColdStartGate';

function jsonResponse(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({
      ok: true,
      data,
      meta: { requestId: 'req-ui-test', timestamp: '2026-12-17T00:00:00.000Z' },
    }),
    { status },
  );
}

describe('@orbitdesk/web App', () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders healthy API and dependency statuses', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: { status: 'ok', service: 'orbitdesk-api', version: '0.1.0', uptimeSeconds: 5 },
            meta: { requestId: 'req-health-1', timestamp: '2026-12-17T00:00:00.000Z' },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            status: 'ready',
            service: 'orbitdesk-api',
            dependencies: {
              postgres: { status: 'ok', latencyMs: 2 },
              redis: { status: 'ok', latencyMs: 1 },
            },
          },
          meta: { requestId: 'req-ready-1', timestamp: '2026-12-17T00:00:00.000Z' },
        }),
        { status: 200 },
      );
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App apiBaseUrl="http://localhost:4000" />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Checking API and infrastructure dependencies/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('ready')).toBeInTheDocument();
    });

    expect(screen.getByText('postgres')).toBeInTheDocument();
    expect(screen.getByText('redis')).toBeInTheDocument();
    expect(screen.getByText('req-ready-1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Portfolio/i })).toHaveAttribute(
      'href',
      'https://hemdan-iota.vercel.app/',
    );
    expect(screen.queryByRole('group', { name: 'Design Theme' })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('renders degraded readiness when API returns 503 with dependency details', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return jsonResponse({
          status: 'ok',
          service: 'orbitdesk-api',
          version: '0.1.0',
          uptimeSeconds: 5,
        });
      }
      return new Response(
        JSON.stringify({
          ok: false,
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'One or more service dependencies are not ready',
            details: {
              status: 'not_ready',
              service: 'orbitdesk-api',
              dependencies: {
                postgres: {
                  status: 'error',
                  latencyMs: 10,
                  message: 'Database connection unavailable',
                },
                redis: { status: 'ok', latencyMs: 1 },
              },
            },
          },
          meta: { requestId: 'req-ready-2', timestamp: '2026-12-17T00:00:00.000Z' },
        }),
        { status: 503 },
      );
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App apiBaseUrl="http://localhost:4000" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('not_ready')).toBeInTheDocument();
    });

    expect(screen.getByText('Database connection unavailable')).toBeInTheDocument();
  });

  it('renders accessible alert on network error and retries on button click', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Network connection refused'));

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App apiBaseUrl="http://localhost:4000" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Network connection refused');
    });

    fireEvent.click(screen.getByRole('button', { name: /Refresh status/i }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(4);
    });
  });

  it('signs in, navigates to Approval Center, and confirms tool execution', async () => {
    const confirmCalls: string[] = [];
    const resumeCalls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return jsonResponse({
          status: 'ok',
          service: 'orbitdesk-api',
          version: '0.1.0',
          uptimeSeconds: 5,
        });
      }
      if (url.endsWith('/ready')) {
        return jsonResponse({
          status: 'ready',
          service: 'orbitdesk-api',
          dependencies: { postgres: { status: 'ok', latencyMs: 1 } },
        });
      }
      if (url.endsWith('/api/v1/auth/login')) {
        return jsonResponse({
          token: 'tok-ui',
          user: { id: 'u1', email: 'owner@orbitdesk.demo', displayName: 'Demo Owner' },
          activeOrganization: { id: 'o1', name: 'Acme Demo Org', slug: 'acme-demo', role: 'owner' },
        });
      }
      if (url.endsWith('/api/v1/organizations')) {
        return jsonResponse({
          organizations: [{ id: 'o1', name: 'Acme Demo Org', slug: 'acme-demo', role: 'owner' }],
          activeOrganizationId: 'o1',
        });
      }
      if (url.endsWith('/api/v1/dashboard/overview')) {
        return jsonResponse({
          connections: [{ provider: 'jira', status: 'connected', count: 1 }],
          workflows: {
            total: 1,
            completed: 0,
            failed: 0,
            awaitingApproval: 1,
            cancelled: 0,
            completionRate: 0,
            failureRate: 0,
          },
          pendingApprovals: 1,
          aiMetrics: {
            avgLatencyMs: 120,
            estimatedCostUsd: 0.002,
            monthlyAiRequests: 1,
            monthlyAiLimit: 25,
            planCode: 'free',
          },
          recentWorkflows: [],
        });
      }
      if (url.endsWith('/api/v1/tool-executions')) {
        return jsonResponse({
          executions: [
            {
              id: 'exec-1',
              workflowRunId: 'wf-11111111-1111-1111-1111-111111111111',
              toolName: 'jira.create_issue',
              input: { projectKey: 'OPS', summary: 'Fix webhook timeout' },
              output: null,
              status: 'pending_approval',
              confirmationStatus: 'pending',
              expiresAt: '2026-12-18T00:00:00.000Z',
              createdAt: '2026-12-17T00:00:00.000Z',
            },
          ],
        });
      }
      if (url.endsWith('/api/v1/tool-executions/exec-1/confirm')) {
        confirmCalls.push('exec-1');
        return jsonResponse({ execution: { id: 'exec-1', status: 'succeeded' } });
      }
      if (url.endsWith('/api/v1/workflows/wf-11111111-1111-1111-1111-111111111111/resume')) {
        resumeCalls.push('wf-1');
        return jsonResponse({
          workflowRun: { id: 'wf-11111111-1111-1111-1111-111111111111', status: 'completed' },
        });
      }
      return jsonResponse({});
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App apiBaseUrl="http://localhost:4000" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Email/i)).toBeInTheDocument();
    });

    fireEvent.input(screen.getByLabelText(/Email/i), {
      target: { value: 'owner@orbitdesk.demo' },
    });
    fireEvent.input(screen.getByLabelText(/Password/i), {
      target: { value: 'DemoPassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: 'Approval Center' }).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('link', { name: 'Approval Center' })[0]!);

    await waitFor(() => {
      expect(screen.getByText('jira.create_issue')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Approve & Execute/i }));
    await waitFor(() => {
      expect(confirmCalls).toEqual(['exec-1']);
      expect(resumeCalls).toEqual(['wf-1']);
    });
  });

  it('renders Evidence-Backed Reports distinguishing facts, inferences, recommendations, and unknowns', async () => {
    window.sessionStorage.setItem(
      'orbitdesk_session_v1',
      JSON.stringify({
        token: 'tok-ui',
        user: { id: 'u1', email: 'owner@orbitdesk.demo', displayName: 'Demo Owner' },
        activeOrganization: { id: 'o1', name: 'Acme Demo Org', slug: 'acme-demo', role: 'owner' },
      }),
    );

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/organizations')) {
        return jsonResponse({
          organizations: [{ id: 'o1', name: 'Acme Demo Org', slug: 'acme-demo', role: 'owner' }],
          activeOrganizationId: 'o1',
        });
      }
      if (url.endsWith('/api/v1/dashboard/overview')) {
        return jsonResponse({
          connections: [{ provider: 'jira', status: 'connected', count: 1 }],
          workflows: {
            total: 1,
            completed: 1,
            failed: 0,
            awaitingApproval: 0,
            cancelled: 0,
            completionRate: 1,
            failureRate: 0,
          },
          pendingApprovals: 0,
          aiMetrics: {
            avgLatencyMs: 90,
            estimatedCostUsd: 0.001,
            monthlyAiRequests: 2,
            monthlyAiLimit: 25,
            planCode: 'free',
          },
          recentWorkflows: [
            {
              id: 'wf-report-1',
              workflowType: 'jira_triage_and_followup',
              status: 'completed',
              latencyMs: 90,
              createdAt: '2026-12-17T00:00:00.000Z',
              summary: {
                answer: 'Webhook timeouts clustered across OPS-101 and OPS-102.',
                verifiedFacts: [
                  {
                    statement: 'OPS-101 reports checkout webhook 504 timeout.',
                    sourceRefs: ['OPS-101'],
                  },
                ],
                inferences: ['Upstream payment webhook worker pool is saturated.'],
                recommendations: ['Implement dead-letter retry queue in OPS.'],
                unknowns: ['Peak gateway latency histogram is unavailable.'],
                citations: [
                  {
                    sourceRef: 'OPS-101',
                    provider: 'jira',
                    title: 'Checkout webhook timeout',
                    url: 'https://example.atlassian.net/browse/OPS-101',
                    excerpt: 'Webhook 504 error',
                  },
                ],
              },
            },
          ],
        });
      }
      return jsonResponse({});
    });

    render(
      <MemoryRouter initialEntries={['/reports']}>
        <App apiBaseUrl="http://localhost:4000" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Evidence-Backed Reports' })).toBeInTheDocument();
      expect(screen.getByText('Verified Facts')).toBeInTheDocument();
    });

    expect(screen.getByText('Inferences')).toBeInTheDocument();
    expect(screen.getByText('Recommendations')).toBeInTheDocument();
    expect(screen.getByText('Unknowns')).toBeInTheDocument();
    expect(screen.getByText(/OPS-101 reports checkout webhook 504 timeout/i)).toBeInTheDocument();
  });

  it('persists session in localStorage across tabs and syncs via storage events', async () => {
    const seededSession = {
      token: 'tok-cross-tab',
      user: { id: 'u1', email: 'owner@orbitdesk.test', displayName: 'Tab Owner' },
      activeOrganization: {
        id: 'org-1',
        name: 'Orbit Org',
        slug: 'orbit-org',
        role: 'owner',
      },
    };
    window.localStorage.setItem('orbitdesk_session_v1', JSON.stringify(seededSession));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/organizations')) {
        return jsonResponse({
          organizations: [seededSession.activeOrganization],
          activeOrganizationId: 'org-1',
        });
      }
      if (url.endsWith('/api/v1/billing/usage')) {
        return jsonResponse({
          planCode: 'free',
          limits: { aiRequestsPerMonth: 25, maxSeats: 3, maxStorageBytes: 50_000_000 },
          usage: { aiRequests: 1, tokensInput: 100, tokensOutput: 50, workflowRuns: 0 },
        });
      }
      return jsonResponse({});
    });

    render(
      <MemoryRouter initialEntries={['/billing']}>
        <App apiBaseUrl="http://localhost:4000" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Usage & Subscription Dashboard' }),
      ).toBeInTheDocument();
    });

    // Simulate signing out from another browser tab
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'orbitdesk_session_v1',
        newValue: null,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign In to Workspace' })).toBeInTheDocument();
    });
  });

  it('shows the free-tier cold-start loader until the backend /health probe succeeds', async () => {
    let calls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return jsonResponse({
        status: 'ok',
        service: 'orbitdesk-api',
        version: '0.1.0',
        uptimeSeconds: 1,
      });
    });

    render(
      <ColdStartGate
        apiBaseUrl="https://orbitdesk-api.onrender.com"
        enabled={true}
        graceDelayMs={10}
        pollIntervalMs={40}
      >
        <div>Workspace Ready</div>
      </ColdStartGate>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Waking Up OrbitDesk Server/i })).toBeVisible();
      expect(screen.getByText(/free cloud tier/i)).toBeVisible();
    });

    await waitFor(() => {
      expect(screen.getByText('Workspace Ready')).toBeVisible();
    });
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it('falls back to /api/v1/status when /health is blocked by a browser extension', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        throw new TypeError('Failed to fetch');
      }
      if (url.endsWith('/api/v1/status')) {
        return jsonResponse({
          status: 'ok',
          service: 'orbitdesk-api',
          version: '0.1.0',
          uptimeSeconds: 42,
        });
      }
      return jsonResponse({
        status: 'ready',
        service: 'orbitdesk-api',
        dependencies: {
          postgres: { status: 'ok', latencyMs: 12 },
          redis: { status: 'ok', latencyMs: 5 },
        },
      });
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <ColdStartGate
          apiBaseUrl="https://orbitdesk-api.onrender.com"
          enabled={true}
          graceDelayMs={10}
          pollIntervalMs={40}
        >
          <App apiBaseUrl="https://orbitdesk-api.onrender.com" />
        </ColdStartGate>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('ready')).toBeInTheDocument();
    });

    expect(screen.getByText('postgres')).toBeInTheDocument();
    expect(screen.getByText('redis')).toBeInTheDocument();
    expect(screen.queryByText(/Connection error/i)).not.toBeInTheDocument();
  });
});
