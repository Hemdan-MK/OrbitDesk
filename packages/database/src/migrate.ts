import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import type { AppLogger } from '@orbitdesk/observability';

const MIGRATION_FILENAME_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/;

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export interface RunMigrationsOptions {
  pool: Pick<Pool, 'connect'>;
  migrationsDir: string;
  logger: AppLogger;
}

/**
 * Lists and validates SQL migration files sorted in deterministic lexical order.
 */
export async function listMigrationFiles(migrationsDir: string): Promise<string[]> {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  for (const file of files) {
    if (!MIGRATION_FILENAME_PATTERN.test(file)) {
      throw new Error(`Invalid migration filename "${file}". Expected NNNN_snake_case.sql format.`);
    }
  }

  return files;
}

async function ensureMigrationsTable(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

/**
 * Runs all unapplied SQL migrations inside individual transactions.
 */
export async function runMigrations(options: RunMigrationsOptions): Promise<MigrationResult> {
  const files = await listMigrationFiles(options.migrationsDir);
  const client = await options.pool.connect();

  try {
    await ensureMigrationsTable(client);
    const existingResult = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version ASC',
    );
    const appliedSet = new Set(existingResult.rows.map((row) => row.version));

    const applied: string[] = [];
    const skipped: string[] = [];

    for (const file of files) {
      if (appliedSet.has(file)) {
        skipped.push(file);
        continue;
      }

      const sql = await readFile(path.join(options.migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
        options.logger.info({ migration: file }, 'Applied database migration');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    return { applied, skipped };
  } finally {
    client.release();
  }
}
