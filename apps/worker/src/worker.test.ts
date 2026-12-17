import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  ReadinessResponseSchema,
  createSuccessResponseSchema,
} from '@orbitdesk/contracts';
import { createLogger } from '@orbitdesk/observability';
import { createWorkerRuntime, type WorkerRuntime } from './worker.js';

describe('@orbitdesk/worker', () => {
  let runtime: WorkerRuntime | undefined;

  afterEach(async () => {
    if (runtime) {
      await runtime.stop();
      runtime = undefined;
    }
  });

  function createTestLogger() {
    return createLogger({
      service: 'orbitdesk-worker-test',
      level: 'silent',
      destination: new PassThrough(),
    });
  }

  it('serves /health and /ready when dependencies are healthy', async () => {
    runtime = await createWorkerRuntime({
      config: { WORKER_HEALTH_PORT: 0 },
      logger: createTestLogger(),
      readinessChecks: {
        postgres: async () => ({ status: 'ok', latencyMs: 1 }),
        redis: async () => ({ status: 'ok', latencyMs: 1 }),
      },
    });

    const healthRes = await fetch(`http://127.0.0.1:${runtime.port}/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = createSuccessResponseSchema(HealthResponseSchema).parse(
      await healthRes.json(),
    );
    expect(healthJson.data.service).toBe('orbitdesk-worker');

    const readyRes = await fetch(`http://127.0.0.1:${runtime.port}/ready`);
    expect(readyRes.status).toBe(200);
    const readyJson = createSuccessResponseSchema(ReadinessResponseSchema).parse(
      await readyRes.json(),
    );
    expect(readyJson.data.status).toBe('ready');
  });

  it('returns 503 on /ready when a dependency is unavailable', async () => {
    runtime = await createWorkerRuntime({
      config: { WORKER_HEALTH_PORT: 0 },
      logger: createTestLogger(),
      readinessChecks: {
        postgres: async () => ({ status: 'ok', latencyMs: 1 }),
        redis: async () => ({
          status: 'error',
          latencyMs: 3,
          message: 'Redis connection unavailable',
        }),
      },
    });

    const readyRes = await fetch(`http://127.0.0.1:${runtime.port}/ready`);
    expect(readyRes.status).toBe(503);
    const errorJson = ApiErrorResponseSchema.parse(await readyRes.json());
    expect(errorJson.error.code).toBe('SERVICE_UNAVAILABLE');
  });
});
