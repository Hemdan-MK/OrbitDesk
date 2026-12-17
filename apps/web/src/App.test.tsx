import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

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

    render(<App apiBaseUrl="http://localhost:4000" />);

    expect(screen.getByText(/Checking API and infrastructure dependencies/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('ready')).toBeInTheDocument();
    });

    expect(screen.getByText('postgres')).toBeInTheDocument();
    expect(screen.getByText('redis')).toBeInTheDocument();
    expect(screen.getByText('req-ready-1')).toBeInTheDocument();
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

    render(<App apiBaseUrl="http://localhost:4000" />);

    await waitFor(() => {
      expect(screen.getByText('not_ready')).toBeInTheDocument();
    });

    expect(screen.getByText('Database connection unavailable')).toBeInTheDocument();
  });

  it('renders accessible alert on network error and retries on button click', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Network connection refused'));

    render(<App apiBaseUrl="http://localhost:4000" />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Network connection refused');
    });

    fireEvent.click(screen.getByRole('button', { name: /Refresh status/i }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(4);
    });
  });

  it('signs in, displays pending workflow approval, and confirms tool execution', async () => {
    const confirmCalls: string[] = [];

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
      if (url.endsWith('/api/v1/integrations')) return jsonResponse({ connections: [] });
      if (url.endsWith('/api/v1/integrations/jira/issues')) return jsonResponse({ issues: [] });
      if (url.endsWith('/api/v1/billing/usage')) {
        return jsonResponse({
          planCode: 'free',
          limits: { aiRequestsPerMonth: 25, maxSeats: 3, maxStorageBytes: 52428800 },
          usage: { aiRequests: 1, tokensInput: 40, tokensOutput: 20, workflowRuns: 1 },
        });
      }
      if (url.endsWith('/api/v1/audit-events')) return jsonResponse({ events: [] });
      if (url.endsWith('/api/v1/workflows')) {
        return jsonResponse({
          workflows: [
            {
              id: 'wf-11111111-1111-1111-1111-111111111111',
              workflowType: 'jira_triage_and_followup',
              status: 'awaiting_approval',
              errorMessage: null,
              createdAt: '2026-12-17T00:00:00.000Z',
            },
          ],
        });
      }
      if (url.includes('/api/v1/workflows/wf-11111111')) {
        if (url.endsWith('/resume')) return jsonResponse({ status: 'completed' });
        return jsonResponse({
          workflowRun: {
            id: 'wf-11111111-1111-1111-1111-111111111111',
            status: 'awaiting_approval',
            summary: { answer: 'Webhook timeouts clustered across OPS-101.', citations: [] },
            errorMessage: null,
          },
          steps: [],
          toolExecutions: [
            {
              id: 'exec-1',
              toolName: 'jira_create_issue',
              input: { projectKey: 'OPS', summary: 'Fix webhook timeout' },
              output: null,
              status: 'pending_approval',
              confirmationStatus: 'pending',
            },
          ],
        });
      }
      if (url.endsWith('/api/v1/tool-executions/exec-1/confirm')) {
        confirmCalls.push('exec-1');
        return jsonResponse({ execution: { id: 'exec-1', status: 'succeeded' } });
      }
      return jsonResponse({});
    });

    render(<App apiBaseUrl="http://localhost:4000" />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Email/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'owner@orbitdesk.demo' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'DemoPassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(screen.getByText('jira_create_issue')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Approve & Execute/i }));
    await waitFor(() => {
      expect(confirmCalls).toEqual(['exec-1']);
    });
  });
});
