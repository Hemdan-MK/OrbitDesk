import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Queue } from 'bullmq';
import { WORKFLOW_QUEUE_NAME, type JiraTriageJobPayload } from '@orbitdesk/ai';
import { parseApiConfig, resolveEncryptionMasterKey } from '@orbitdesk/config';
import { checkDatabaseHealth, closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import { S3ObjectStorageClient, type ObjectStorageClient } from '@orbitdesk/integrations';
import { createLogger } from '@orbitdesk/observability';
import { createApp } from './app.js';
import { checkRedisHealth, createRedisClient } from './health.js';

function loadRootEnvIfPresent(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const rootEnvPath = path.resolve(currentDir, '../../../.env');
  if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(rootEnvPath);
  }
}

function parseRedisConnection(redisUrl: string) {
  const parsed = new URL(redisUrl);
  const dbMatch = /^\/(\d+)$/.exec(parsed.pathname);
  const db = dbMatch ? Number(dbMatch[1]) : undefined;
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    ...(db !== undefined ? { db } : {}),
    maxRetriesPerRequest: null,
  };
}

async function start(): Promise<void> {
  loadRootEnvIfPresent();
  const config = parseApiConfig();
  const encryptionMasterKey = resolveEncryptionMasterKey(config);
  const logger = createLogger({
    service: 'orbitdesk-api',
    level: config.LOG_LEVEL,
  });

  const pool = createDatabasePool({ connectionString: config.DATABASE_URL });
  const redis = createRedisClient(config.REDIS_URL);
  redis.on('error', () => {
    // Readiness endpoint handles transient Redis errors without crashing startup.
  });

  const workflowQueue = new Queue<JiraTriageJobPayload>(WORKFLOW_QUEUE_NAME, {
    connection: parseRedisConnection(config.REDIS_URL),
  });

  let objectStorage: ObjectStorageClient | undefined;
  if (
    config.OBJECT_STORAGE_ENDPOINT &&
    config.OBJECT_STORAGE_ACCESS_KEY &&
    config.OBJECT_STORAGE_SECRET_KEY
  ) {
    objectStorage = new S3ObjectStorageClient({
      endpoint: config.OBJECT_STORAGE_ENDPOINT,
      bucket: config.OBJECT_STORAGE_BUCKET,
      accessKeyId: config.OBJECT_STORAGE_ACCESS_KEY,
      secretAccessKey: config.OBJECT_STORAGE_SECRET_KEY,
      region: config.MINIO_REGION,
    });
  }

  const app = createApp({
    config,
    logger,
    pool,
    workflowQueue,
    objectStorage,
    encryptionMasterKey,
    allowPrivateIntegrationUrlsForTest: config.NODE_ENV === 'test',
    readinessChecks: {
      postgres: () => checkDatabaseHealth(pool),
      redis: () => checkRedisHealth(redis),
    },
  });

  const server = app.listen(config.PORT, '0.0.0.0', () => {
    logger.info({ port: config.PORT, env: config.NODE_ENV }, 'OrbitDesk API listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down OrbitDesk API');
    server.close(async () => {
      try {
        await Promise.allSettled([workflowQueue.close(), closeDatabasePool(pool), redis.quit()]);
      } finally {
        process.exit(0);
      }
    });
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Failed to start OrbitDesk API');
  process.exit(1);
});
