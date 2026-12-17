import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseApiConfig } from '@orbitdesk/config';
import { createLogger } from '@orbitdesk/observability';
import { closeDatabasePool, createDatabasePool } from './client.js';
import { runMigrations } from './migrate.js';

function loadRootEnvIfPresent(startDir: string): void {
  const rootEnvPath = path.resolve(startDir, '../../../.env');
  if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(rootEnvPath);
  }
}

async function main(): Promise<void> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  loadRootEnvIfPresent(currentDir);

  const config = parseApiConfig();
  const logger = createLogger({
    service: 'orbitdesk-migrator',
    level: config.LOG_LEVEL,
  });

  const migrationsDir = path.resolve(currentDir, '../migrations');
  const pool = createDatabasePool({ connectionString: config.DATABASE_URL });

  try {
    const result = await runMigrations({ pool, migrationsDir, logger });
    logger.info(
      { appliedCount: result.applied.length, skippedCount: result.skipped.length },
      'Database migrations completed',
    );
  } finally {
    await closeDatabasePool(pool);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Migration failed');
  process.exit(1);
});
