import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import type { Pool } from 'pg';
import {
  DeterministicLocalLlmProvider,
  GeminiLlmProvider,
  OpenAICompatibleLlmProvider,
  WORKFLOW_QUEUE_NAME,
  executeJiraTriageWorkflow,
  type JiraTriageJobPayload,
  type LlmProvider,
} from '@orbitdesk/ai';
import { decryptSecret } from '@orbitdesk/auth';
import type { WorkerConfig } from '@orbitdesk/config';
import {
  buildErrorResponse,
  buildSuccessResponse,
  type DependencyStatus,
  type HealthResponse,
  type ReadinessResponse,
} from '@orbitdesk/contracts';
import {
  DeterministicLocalEmbeddingProvider,
  syncDueConnections,
  type EmbeddingProvider,
} from '@orbitdesk/integrations';
import type { AppLogger } from '@orbitdesk/observability';

export const INTEGRATION_SYNC_QUEUE_NAME = 'orbitdesk.integration_sync';

export interface IntegrationSyncJobPayload {
  maxAgeMinutes: number;
  batchLimit: number;
}

export type WorkerReadinessChecks = Record<string, () => Promise<DependencyStatus>>;

export interface WorkerQueueConfig {
  pool: Pool;
  redisConnection: ConnectionOptions;
  encryptionMasterKey: string;
  embeddingProvider?: EmbeddingProvider;
  llmProvider?: LlmProvider;
  allowPrivateForTest?: boolean;
  autoSyncIntervalMinutes?: number;
}

export interface WorkerRuntimeOptions {
  config: Pick<WorkerConfig, 'WORKER_HEALTH_PORT'>;
  logger: AppLogger;
  readinessChecks: WorkerReadinessChecks;
  queueConfig?: WorkerQueueConfig;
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
 * Starts the worker health/readiness server and optional BullMQ workflow processor.
 */
export async function createWorkerRuntime(options: WorkerRuntimeOptions): Promise<WorkerRuntime> {
  const service = 'orbitdesk-worker';
  const version = options.version ?? '0.1.0';
  const registeredQueues: string[] = [];
  let bullWorker: Worker<JiraTriageJobPayload> | undefined;
  let syncQueue: Queue<IntegrationSyncJobPayload> | undefined;
  let syncWorker: Worker<IntegrationSyncJobPayload> | undefined;

  if (options.queueConfig) {
    const qc = options.queueConfig;
    const embeddingProvider = qc.embeddingProvider ?? new DeterministicLocalEmbeddingProvider();
    const llmProvider = qc.llmProvider ?? new DeterministicLocalLlmProvider();

    bullWorker = new Worker<JiraTriageJobPayload>(
      WORKFLOW_QUEUE_NAME,
      async (job) => {
        return executeJiraTriageWorkflow(
          {
            pool: qc.pool,
            encryptionMasterKey: qc.encryptionMasterKey,
            embeddingProvider,
            llmProvider,
            logger: options.logger,
            allowPrivateForTest: qc.allowPrivateForTest,
          },
          job.data,
        );
      },
      {
        connection: qc.redisConnection,
        concurrency: 2,
      },
    );

    bullWorker.on('failed', (job, err) => {
      options.logger.error({ jobId: job?.id, err: err.message }, 'BullMQ workflow job failed');
    });

    registeredQueues.push(WORKFLOW_QUEUE_NAME);

    const autoSyncMinutes = qc.autoSyncIntervalMinutes ?? 0;
    if (autoSyncMinutes > 0) {
      syncQueue = new Queue<IntegrationSyncJobPayload>(INTEGRATION_SYNC_QUEUE_NAME, {
        connection: qc.redisConnection,
      });

      syncWorker = new Worker<IntegrationSyncJobPayload>(
        INTEGRATION_SYNC_QUEUE_NAME,
        async (job) => {
          const summary = await syncDueConnections(qc.pool, {
            maxAgeMinutes: job.data.maxAgeMinutes ?? autoSyncMinutes,
            batchLimit: job.data.batchLimit ?? 20,
            decryptCredentials: (encrypted) =>
              JSON.parse(decryptSecret(encrypted, qc.encryptionMasterKey)) as Record<
                string,
                string
              >,
            embeddingProvider,
            allowPrivateForTest: qc.allowPrivateForTest,
          });

          for (const synced of summary.results) {
            await qc.pool.query(
              `
              INSERT INTO audit_events (
                organization_id, actor_type, action, resource_type, resource_id, metadata_json
              )
              VALUES ($1, 'system', $2, 'integration_connection', $3, $4::jsonb)
              `,
              [
                synced.organizationId,
                `integration.${synced.provider}.auto_sync`,
                synced.connectionId,
                JSON.stringify({
                  syncedCount: synced.syncedCount,
                  chunkCount: synced.chunkCount,
                }),
              ],
            );
          }

          options.logger.info(
            {
              attempted: summary.attempted,
              succeeded: summary.succeeded,
              failed: summary.failed,
            },
            'Periodic integration sync sweep completed',
          );
          return summary;
        },
        {
          connection: qc.redisConnection,
          concurrency: 1,
        },
      );

      syncWorker.on('failed', (job, err) => {
        options.logger.error(
          { jobId: job?.id, err: err.message },
          'BullMQ periodic integration sync failed',
        );
      });

      await syncQueue.upsertJobScheduler(
        'periodic-integration-sync',
        { every: autoSyncMinutes * 60_000 },
        {
          name: 'sync-due-connections',
          data: { maxAgeMinutes: autoSyncMinutes, batchLimit: 20 },
        },
      );

      registeredQueues.push(INTEGRATION_SYNC_QUEUE_NAME);
    }
  }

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
    server.listen(options.config.WORKER_HEALTH_PORT, '127.0.0.1', () => {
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
    stop: async () => {
      if (syncWorker) {
        await syncWorker.close();
      }
      if (syncQueue) {
        await syncQueue.close();
      }
      if (bullWorker) {
        await bullWorker.close();
      }
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
  };
}

export function resolveWorkerLlmProvider(
  config: Pick<WorkerConfig, 'LLM_PROVIDER' | 'LLM_API_KEY' | 'GEMINI_API_KEY' | 'LLM_MODEL'>,
): LlmProvider {
  const target = config.LLM_PROVIDER?.trim().toLowerCase();
  const geminiKey = config.GEMINI_API_KEY || config.LLM_API_KEY;
  if (target === 'gemini' && geminiKey) {
    return new GeminiLlmProvider({
      apiKey: geminiKey,
      model: config.LLM_MODEL,
    });
  }
  if (target === 'openai' && config.LLM_API_KEY) {
    return new OpenAICompatibleLlmProvider({
      apiKey: config.LLM_API_KEY,
      model: config.LLM_MODEL,
    });
  }
  return new DeterministicLocalLlmProvider();
}
