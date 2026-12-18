import type { Pool } from 'pg';
import { decryptSecret } from '@orbitdesk/auth';
import type { IntegrationProvider } from '@orbitdesk/contracts';
import {
  JiraClient,
  chunkText,
  formatPgVector,
  normalizeJiraIssue,
  type EmbeddingProvider,
  type JiraAuthConfig,
  type NormalizedExternalItem,
} from '@orbitdesk/integrations';
import { AppError } from '../errors.js';

export interface StoredConnectionRow {
  id: string;
  organization_id: string;
  provider: IntegrationProvider;
  external_account_id: string;
  display_name: string;
  base_url: string;
  status: string;
  encrypted_credentials: string;
  last_synced_at: Date | null;
}

/**
 * Loads an organization-scoped integration connection and decrypts its stored credentials server-side.
 */
export async function loadAuthorizedConnection(
  pool: Pool,
  params: {
    organizationId: string;
    connectionId?: string;
    provider?: IntegrationProvider;
    encryptionMasterKey: string;
  },
): Promise<{ connection: StoredConnectionRow; credentials: Record<string, string> }> {
  const result = params.connectionId
    ? await pool.query<StoredConnectionRow>(
        `
        SELECT id, organization_id, provider, external_account_id, display_name, base_url, status, encrypted_credentials, last_synced_at
        FROM integration_connections
        WHERE id = $1 AND organization_id = $2
        LIMIT 1
        `,
        [params.connectionId, params.organizationId],
      )
    : await pool.query<StoredConnectionRow>(
        `
        SELECT id, organization_id, provider, external_account_id, display_name, base_url, status, encrypted_credentials, last_synced_at
        FROM integration_connections
        WHERE organization_id = $1 AND provider = $2 AND status = 'active'
        ORDER BY updated_at DESC
        LIMIT 1
        `,
        [params.organizationId, params.provider ?? 'jira'],
      );

  const connection = result.rows[0];
  if (!connection) {
    throw new AppError(404, 'NOT_FOUND', 'Integration connection not found');
  }

  const decryptedJson = decryptSecret(connection.encrypted_credentials, params.encryptionMasterKey);
  const credentials = JSON.parse(decryptedJson) as Record<string, string>;
  return { connection, credentials };
}

/**
 * Persists normalized external items and vectorized knowledge chunks inside a tenant-scoped transaction.
 */
export async function upsertNormalizedItems(
  pool: Pool,
  params: {
    organizationId: string;
    connectionId: string;
    items: NormalizedExternalItem[];
    embeddingProvider: EmbeddingProvider;
    storageKeysByExternalId?: Map<string, string>;
  },
): Promise<{ syncedCount: number; chunkCount: number }> {
  if (params.items.length === 0) {
    await pool.query('UPDATE integration_connections SET last_synced_at = NOW() WHERE id = $1', [
      params.connectionId,
    ]);
    return { syncedCount: 0, chunkCount: 0 };
  }

  const chunkPlans = params.items.map((item) => ({
    item,
    chunks: chunkText(item.content, { maxChars: 600, overlapChars: 80, sectionTitle: item.title }),
  }));

  const allTexts = chunkPlans.flatMap((plan) => plan.chunks.map((chunk) => chunk.content));
  const embeddings =
    allTexts.length > 0
      ? await params.embeddingProvider.embed(allTexts, { taskType: 'RETRIEVAL_DOCUMENT' })
      : [];

  const client = await pool.connect();
  let embeddingCursor = 0;
  let totalChunks = 0;

  try {
    await client.query('BEGIN');

    for (const plan of chunkPlans) {
      const { item, chunks } = plan;
      const storageKey = params.storageKeysByExternalId?.get(item.externalId) ?? null;

      const itemResult = await client.query<{ id: string }>(
        `
        INSERT INTO external_items (
          organization_id,
          connection_id,
          provider,
          item_type,
          external_id,
          title,
          content,
          status,
          priority,
          url,
          storage_key,
          visibility,
          allowed_principals,
          metadata_json,
          source_updated_at,
          synced_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::text[], $14::jsonb, $15, NOW())
        ON CONFLICT (organization_id, provider, external_id)
        DO UPDATE SET
          connection_id = EXCLUDED.connection_id,
          title = EXCLUDED.title,
          content = EXCLUDED.content,
          status = EXCLUDED.status,
          priority = EXCLUDED.priority,
          url = EXCLUDED.url,
          storage_key = COALESCE(EXCLUDED.storage_key, external_items.storage_key),
          visibility = EXCLUDED.visibility,
          allowed_principals = EXCLUDED.allowed_principals,
          metadata_json = EXCLUDED.metadata_json,
          source_updated_at = EXCLUDED.source_updated_at,
          synced_at = NOW()
        RETURNING id
        `,
        [
          params.organizationId,
          params.connectionId,
          item.provider,
          item.itemType,
          item.externalId,
          item.title,
          item.content,
          item.status,
          item.priority,
          item.url,
          storageKey,
          item.visibility,
          item.allowedPrincipals,
          JSON.stringify(item.metadata),
          item.sourceUpdatedAt,
        ],
      );
      const externalItemId = itemResult.rows[0]!.id;

      await client.query('DELETE FROM knowledge_chunks WHERE external_item_id = $1', [
        externalItemId,
      ]);

      for (const chunk of chunks) {
        const vector = embeddings[embeddingCursor++];
        if (!vector) {
          throw new Error('Embedding count mismatch while persisting chunks');
        }
        await client.query(
          `
          INSERT INTO knowledge_chunks (
            organization_id,
            external_item_id,
            provider,
            chunk_index,
            content,
            source_ref,
            section_title,
            visibility,
            allowed_principals,
            embedding,
            metadata_json
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10::vector, $11::jsonb)
          `,
          [
            params.organizationId,
            externalItemId,
            item.provider,
            chunk.chunkIndex,
            chunk.content,
            item.externalId,
            chunk.sectionTitle ?? item.title,
            item.visibility,
            item.allowedPrincipals,
            formatPgVector(vector),
            JSON.stringify({ url: item.url, status: item.status, priority: item.priority }),
          ],
        );
        totalChunks++;
      }
    }

    await client.query(
      'UPDATE integration_connections SET last_synced_at = NOW(), updated_at = NOW() WHERE id = $1',
      [params.connectionId],
    );

    await client.query('COMMIT');
    return { syncedCount: params.items.length, chunkCount: totalChunks };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Fetches issues from Jira Cloud and persists them into tenant-scoped external_items + knowledge_chunks.
 */
export async function syncJiraConnection(
  pool: Pool,
  params: {
    organizationId: string;
    connectionId?: string;
    jql: string;
    maxResults: number;
    encryptionMasterKey: string;
    embeddingProvider: EmbeddingProvider;
    allowPrivateForTest?: boolean;
  },
): Promise<{
  connectionId: string;
  syncedCount: number;
  chunkCount: number;
  issues: NormalizedExternalItem[];
}> {
  const { connection, credentials } = await loadAuthorizedConnection(pool, {
    organizationId: params.organizationId,
    connectionId: params.connectionId,
    provider: 'jira',
    encryptionMasterKey: params.encryptionMasterKey,
  });

  if (connection.provider !== 'jira') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Selected connection is not a Jira integration');
  }

  const jiraClient = new JiraClient({ allowPrivateForTest: params.allowPrivateForTest });
  const authConfig: JiraAuthConfig = {
    baseUrl: connection.base_url,
    email: credentials.email,
    apiToken: credentials.apiToken,
    accessToken: credentials.accessToken,
  };

  const rawIssues = await jiraClient.searchIssues(authConfig, params.jql, params.maxResults);
  const normalized = rawIssues.map((issue) =>
    normalizeJiraIssue(issue, connection.base_url, params.organizationId),
  );

  const stats = await upsertNormalizedItems(pool, {
    organizationId: params.organizationId,
    connectionId: connection.id,
    items: normalized,
    embeddingProvider: params.embeddingProvider,
  });

  return {
    connectionId: connection.id,
    ...stats,
    issues: normalized,
  };
}
