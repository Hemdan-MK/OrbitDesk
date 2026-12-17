import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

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
        return new Response(
          JSON.stringify({
            ok: true,
            data: { status: 'ok', service: 'orbitdesk-api', version: '0.1.0', uptimeSeconds: 5 },
            meta: { requestId: 'req-health-2', timestamp: '2026-12-17T00:00:00.000Z' },
          }),
          { status: 200 },
        );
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
});
