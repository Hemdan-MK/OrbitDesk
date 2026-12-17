import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { WorkerConfig } from '@orbitdesk/config';
import {
  buildErrorResponse,
  buildSuccessResponse,
  type DependencyStatus,
  type HealthResponse,
  type ReadinessResponse,
} from '@orbitdesk/contracts';
import type { AppLogger } from '@orbitdesk/observability';

export type WorkerReadinessChecks = Record<string, () => Promise<DependencyStatus>>;

export interface WorkerRuntimeOptions {
  config: Pick<WorkerConfig, 'WORKER_HEALTH_PORT'>;
  logger: AppLogger;
  readinessChecks: WorkerReadinessChecks;
  version?: string;
}

export interface WorkerRuntime {
  port: number;
  registeredQueues: readonly string[];
  stop: () => Promise<void>;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/**
 * Starts the worker health/readiness HTTP server and returns a handle for graceful shutdown.
 */
export async function createWorkerRuntime(options: WorkerRuntimeOptions): Promise<WorkerRuntime> {
  const service = 'orbitdesk-worker';
  const version = options.version ?? '0.1.0';
  const registeredQueues: readonly string[] = [];

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const requestId = randomUUID();
    const pathname = (req.url ?? '/').split('?')[0];

    if (req.method === 'GET' && pathname === '/health') {
      const payload: HealthResponse = {
        status: 'ok',
        service,
        version,
        uptimeSeconds: Number(process.uptime().toFixed(2)),
      };
      sendJson(res, 200, buildSuccessResponse(payload, requestId));
      return;
    }

    if (req.method === 'GET' && pathname === '/ready') {
      const entries = await Promise.all(
        Object.entries(options.readinessChecks).map(async ([name, check]) => {
          try {
            return [name, await check()] as const;
          } catch {
            return [
              name,
              {
                status: 'error',
                latencyMs: 0,
                message: `${name} readiness probe failed`,
              } satisfies DependencyStatus,
            ] as const;
          }
        }),
      );

      const dependencies = Object.fromEntries(entries);
      const allHealthy = Object.values(dependencies).every((dep) => dep.status === 'ok');
      const payload: ReadinessResponse = {
        status: allHealthy ? 'ready' : 'not_ready',
        service,
        dependencies,
      };

      if (allHealthy) {
        sendJson(res, 200, buildSuccessResponse(payload, requestId));
      } else {
        sendJson(
          res,
          503,
          buildErrorResponse(
            'SERVICE_UNAVAILABLE',
            'Worker dependencies are not ready',
            requestId,
            payload,
          ),
        );
      }
      return;
    }

    sendJson(res, 404, buildErrorResponse('NOT_FOUND', 'Route not found', requestId));
  };

  const server = createServer((req, res) => {
    void handleRequest(req, res).catch((error: unknown) => {
      options.logger.error(
        { err: error instanceof Error ? error.message : 'Unknown worker error' },
        'Worker health request failed',
      );
      if (!res.headersSent) {
        sendJson(
          res,
          500,
          buildErrorResponse('INTERNAL_ERROR', 'An unexpected error occurred', randomUUID()),
        );
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.config.WORKER_HEALTH_PORT, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const port =
    typeof address === 'object' && address !== null
      ? address.port
      : options.config.WORKER_HEALTH_PORT;
  options.logger.info({ port, queues: registeredQueues.length }, 'OrbitDesk worker runtime ready');

  return {
    port,
    registeredQueues,
    stop: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      }),
  };
}
