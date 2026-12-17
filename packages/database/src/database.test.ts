import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkDatabaseHealth, listMigrationFiles } from './index.js';

describe('@orbitdesk/database', () => {
  it('returns ok status when SELECT 1 succeeds', async () => {
    const status = await checkDatabaseHealth({
      query: async () => ({ rows: [{ ok: 1 }] }),
    });

    expect(status.status).toBe('ok');
    expect(status.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('sanitizes database errors without leaking connection strings or secrets', async () => {
    const status = await checkDatabaseHealth({
      query: async () => {
        throw new Error('ECONNREFUSED postgresql://orbitdesk:secret_pw@db.internal:5432/orbitdesk');
      },
    });

    expect(status.status).toBe('error');
    expect(status.message).toBe('Database connection unavailable');
    expect(status.message).not.toContain('secret_pw');
    expect(status.message).not.toContain('postgresql://');
  });

  it('lists and sorts repository SQL migrations', async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationsDir = path.resolve(currentDir, '../migrations');
    const files = await listMigrationFiles(migrationsDir);

    expect(files).toContain('0001_init_extensions.sql');
  });

  it('rejects malformed migration filenames', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'orbitdesk-mig-'));
    try {
      await writeFile(path.join(tempDir, 'bad-name.sql'), 'SELECT 1;');
      await expect(listMigrationFiles(tempDir)).rejects.toThrow(/Invalid migration filename/);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
