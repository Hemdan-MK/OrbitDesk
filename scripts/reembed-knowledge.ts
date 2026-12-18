import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseApiConfig } from '@orbitdesk/config';
import { closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import {
  GEMINI_EMBED_BATCH_SIZE,
  formatPgVector,
  resolveEmbeddingProvider,
} from '@orbitdesk/integrations';

function loadRootEnv(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const rootEnv = path.resolve(currentDir, '../.env');
  if (existsSync(rootEnv) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(rootEnv);
  }
}

function parseOrgFlag(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--org' && argv[i + 1]) {
      return argv[i + 1];
    }
    if (arg?.startsWith('--org=')) {
      return arg.slice('--org='.length) || undefined;
    }
  }
  return undefined;
}

async function main(): Promise<void> {
  loadRootEnv();
  const orgFilter = parseOrgFlag(process.argv.slice(2));
  const config = parseApiConfig();
  const pool = createDatabasePool({ connectionString: config.DATABASE_URL });
  const embeddingProvider = resolveEmbeddingProvider({
    EMBEDDING_PROVIDER: config.EMBEDDING_PROVIDER,
    EMBEDDING_MODEL: config.EMBEDDING_MODEL,
    LLM_PROVIDER: config.LLM_PROVIDER,
    LLM_API_KEY: config.LLM_API_KEY,
    GEMINI_API_KEY: config.GEMINI_API_KEY,
  });

  console.log(
    `Re-embedding knowledge_chunks using provider: ${embeddingProvider.name}${orgFilter ? ` (org=${orgFilter})` : ''}`,
  );

  try {
    const { rows } = orgFilter
      ? await pool.query<{ id: string; content: string }>(
          `
          SELECT kc.id, kc.content
          FROM knowledge_chunks kc
          JOIN organizations o ON o.id = kc.organization_id
          WHERE o.id::text = $1 OR o.slug = $1
          ORDER BY kc.created_at ASC
          `,
          [orgFilter],
        )
      : await pool.query<{ id: string; content: string }>(
          'SELECT id, content FROM knowledge_chunks ORDER BY created_at ASC',
        );
    const total = rows.length;
    console.log(`Found ${total} knowledge_chunks rows to process.`);

    if (total === 0) {
      return;
    }

    let updated = 0;
    for (let offset = 0; offset < rows.length; offset += GEMINI_EMBED_BATCH_SIZE) {
      const batch = rows.slice(offset, offset + GEMINI_EMBED_BATCH_SIZE);
      const vectors = await embeddingProvider.embed(
        batch.map((row) => row.content),
        { taskType: 'RETRIEVAL_DOCUMENT' },
      );

      await pool.query('BEGIN');
      try {
        for (let i = 0; i < batch.length; i++) {
          const row = batch[i]!;
          const vec = vectors[i];
          if (!vec) {
            throw new Error(`Missing embedding vector at batch index ${i}`);
          }
          await pool.query('UPDATE knowledge_chunks SET embedding = $1::vector WHERE id = $2', [
            formatPgVector(vec),
            row.id,
          ]);
        }
        await pool.query('COMMIT');
      } catch (err) {
        await pool.query('ROLLBACK');
        throw err;
      }

      updated += batch.length;
      console.log(`Re-embedded ${updated}/${total} chunks...`);
    }

    console.log(`Successfully re-embedded all ${updated} knowledge chunks.`);
  } finally {
    await closeDatabasePool(pool);
  }
}

void main().catch((err) => {
  console.error('Knowledge re-embed failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
