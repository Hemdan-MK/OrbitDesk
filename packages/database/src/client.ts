import { Pool } from 'pg';
import type { DependencyStatus } from '@orbitdesk/contracts';

export interface DatabasePoolOptions {
  connectionString: string;
  max?: number;
  connectionTimeoutMs?: number;
  idleTimeoutMs?: number;
}

/**
 * Minimal query interface supported by pg.Pool and test doubles.
 */
export interface Queryable {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
}

/**
 * Creates a configured PostgreSQL connection pool.
 */
export function createDatabasePool(options: DatabasePoolOptions): Pool {
  return new Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? 10000,
    idleTimeoutMillis: options.idleTimeoutMs ?? 30000,
  });
}

/**
 * Executes a bounded health probe against PostgreSQL without exposing connection strings or credentials.
 */
export async function checkDatabaseHealth(
  pool: Queryable,
  timeoutMs = 2000,
): Promise<DependencyStatus> {
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      pool.query('SELECT 1 AS ok'),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Database health probe timed out'));
        }, timeoutMs);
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
      message: isTimeout ? 'Database health check timed out' : 'Database connection unavailable',
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Gracefully drains and closes a PostgreSQL pool.
 */
export async function closeDatabasePool(pool: Pool): Promise<void> {
  await pool.end();
}
