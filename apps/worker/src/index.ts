import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';
import { parseWorkerConfig } from '@orbitdesk/config';
import type { DependencyStatus } from '@orbitdesk/contracts';
import { checkDatabaseHealth, closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import { createLogger } from '@orbitdesk/observability';
import { createWorkerRuntime } from './worker.js';

function loadRootEnvIfPresent(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const rootEnvPath = path.resolve(currentDir, '../../../.env');
  if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(rootEnvPath);
  }
}

async function checkRedisHealth(redis: Redis, timeoutMs = 2000): Promise<DependencyStatus> {
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      (async () => {
        if (redis.status === 'wait') {
          await redis.connect();
        }
        const reply = await redis.ping();
        if (reply !== 'PONG') {
          throw new Error('Unexpected Redis ping reply');
        }
      })(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Redis health probe timed out')), timeoutMs);
      }),
    ]);

    return {
      status: 'ok',
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  } catch (error) {
    const isTimeout = error instanceof Error && error.message.includes('timed out');
    return {
      status: 'error',
      latencyMs: Math.max(0, Date.now() - startedAt),
      message: isTimeout ? 'Redis health check timed out' : 'Redis connection unavailable',
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function start(): Promise<void> {
  loadRootEnvIfPresent();
  const config = parseWorkerConfig();
  const logger = createLogger({
    service: 'orbitdesk-worker',
    level: config.LOG_LEVEL,
  });

  const pool = createDatabasePool({ connectionString: config.DATABASE_URL });
  const redis = new Redis(config.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
    connectTimeout: 2000,
    retryStrategy: () => null,
  });
  redis.on('error', () => {
    // Readiness probe handles transient Redis errors gracefully.
  });

  const runtime = await createWorkerRuntime({
    config,
    logger,
    readinessChecks: {
      postgres: () => checkDatabaseHealth(pool),
      redis: () => checkRedisHealth(redis),
    },
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down OrbitDesk worker');
    await Promise.allSettled([runtime.stop(), closeDatabasePool(pool), redis.quit()]);
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Failed to start OrbitDesk worker');
  process.exit(1);
});
