import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseApiConfig, resolveEncryptionMasterKey } from '@orbitdesk/config';
import { checkDatabaseHealth, closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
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

  const app = createApp({
    config,
    logger,
    pool,
    encryptionMasterKey,
    readinessChecks: {
      postgres: () => checkDatabaseHealth(pool),
      redis: () => checkRedisHealth(redis),
    },
  });

  const server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT, env: config.NODE_ENV }, 'OrbitDesk API listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down OrbitDesk API');
    server.close(async () => {
      try {
        await Promise.allSettled([closeDatabasePool(pool), redis.quit()]);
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
